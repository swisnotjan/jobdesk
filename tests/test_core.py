import importlib.util
import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

spec = importlib.util.spec_from_file_location('jobdesk', Path(__file__).resolve().parents[1] / 'server.py')
app = importlib.util.module_from_spec(spec)
spec.loader.exec_module(app)


class CoreTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        app.DATA = Path(self.tmp.name)
        self.token = app.init()

    def tearDown(self):
        self.tmp.cleanup()

    def test_repost_keeps_application_and_description(self):
        jid = app.upsert({'url': 'https://www.linkedin.com/jobs/view/123/?trk=x', 'description': 'a'*1000})
        app.set_status(jid, 'applied')
        same = app.upsert({'url': 'https://linkedin.com/jobs/view/senior-designer-123/?trackingId=y', 'description': 'snippet'})
        self.assertEqual(jid, same)
        job = app.get_job(jid)
        self.assertEqual('applied', job['status'])
        self.assertEqual('a'*1000, job['description'])
        self.assertTrue(job['applied_at'])

    def test_hh_subdomains_and_query_identity(self):
        self.assertEqual(app.canonical('https://spb.hh.ru/vacancy/12?from=search'), 'hh:12')
        self.assertEqual(app.canonical('https://jobs.example.com/x?utm_source=a&job=1'), 'https://jobs.example.com/x?job=1')
        self.assertNotEqual(app.canonical('https://jobs.example.com/x?job=1'), app.canonical('https://jobs.example.com/x?job=2'))
        for url in ['javascript:alert(1)', 'https://user:pass@a.com/x', 'file:///a']:
            with self.assertRaises(ValueError): app.canonical(url)

    def test_journal_seen_is_not_applied(self):
        app.import_data({'format':'md', 'content':'| [https://www.linkedin.com/jobs/view/42/](https://www.linkedin.com/jobs/view/42/) | Studio — Designer | `key` |'})
        self.assertEqual(app.get_job(1)['status'], 'seen')
        self.assertIsNone(app.get_job(1)['applied_at'])

    def test_csv_promotes_seen_and_preserves_date(self):
        jid = app.upsert({'url':'https://hh.ru/vacancy/1','status':'seen'})
        app.import_data({'format':'csv','content':'Компания,Вакансия,Ссылка,Статус,Дата\nAcme,Designer,https://hh.ru/vacancy/1,Applied,2026-10-21\n'})
        job=app.get_job(jid)
        self.assertEqual(job['status'],'applied')
        self.assertEqual(job['applied_at'],'2026-10-21')

    def test_restart_preserves_pending_and_makes_running_retryable(self):
        tid=app.queue('analyze',{'ids':[1]})
        self.assertEqual(tid,app.queue('analyze',{'ids':[1]}))
        with app.connect() as db: db.execute("UPDATE tasks SET state='running' WHERE id=?",(tid,))
        app.init()
        with app.connect() as db: row=db.execute('SELECT * FROM tasks WHERE id=?',(tid,)).fetchone()
        self.assertEqual(row['state'],'failed')
        self.assertIn('Повторить',row['error'])

    def test_no_reanalysis_if_profile_and_text_unchanged(self):
        jid=app.upsert({'url':'https://example.com/job/1','description':'Product Designer. '*30})
        app.put_setting('profile','Candidate profile')
        result={'verdict':'yes','reason':'Good','risk':'','eligibility':'unknown','company':'Acme','title':'Designer','duplicate_of':999}
        with patch.object(app,'codex',return_value=result) as ai:
            app.analyze([jid]);app.analyze([jid]);self.assertEqual(ai.call_count,1)
            app.put_setting('profile','Changed profile');app.analyze([jid]);self.assertEqual(ai.call_count,2)
        self.assertIsNone(json.loads(app.get_job(jid)['assessment'])['duplicate_of'])

    def test_private_and_redirect_targets_rejected(self):
        for url in ['http://example.com','https://localhost','https://127.0.0.1','https://[::1]/','https://example.com:8443/']:
            with self.assertRaises(ValueError): app.public_url(url)
        redirect=app.PublicRedirect()
        with self.assertRaises(ValueError): redirect.redirect_request(None,None,302,'',{},'https://127.0.0.1/secrets')

    def test_answer_ids_must_belong_to_form(self):
        jid=app.upsert({'url':'https://example.com/jobs/1','description':'Designer'})
        result={'answers':[{'field_id':'real','answer':'A','needs_input':False,'explanation':''},{'field_id':'invented','answer':'B','needs_input':False,'explanation':''}]}
        with patch.object(app,'codex',return_value=result):
            answers=app.answers({'job_id':jid,'fields':[{'id':'real','label':'Name'}]})
        self.assertEqual(len(answers['answers']),1)

    def test_backup_restores_profile_aliases_events_and_sources(self):
        backup={'profile':'My profile','jobs':[{'id':55,'url':'https://hh.ru/vacancy/55','status':'applied','description':'description','applied_at':'2026-10-20'}],
                'aliases':[{'url':'https://spb.hh.ru/vacancy/55','job_id':55}],
                'events':[{'job_id':55,'at':'2026-10-20','kind':'answers','payload':'{}'}],
                'sources':[{'url':'https://hh.ru/search/vacancy?text=designer','title':'Design'}]}
        for _ in range(2): app.import_data({'format':'json','content':json.dumps(backup)})
        self.assertEqual(app.setting('profile'),'My profile')
        with app.connect() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM jobs').fetchone()[0],1)
            self.assertEqual(db.execute('SELECT count(*) FROM events').fetchone()[0],1)
            self.assertEqual(db.execute('SELECT count(*) FROM sources').fetchone()[0],1)

    def test_drafts_survive_backup_without_overwriting_current_edits(self):
        jid=app.upsert({'url':'https://hh.ru/vacancy/123','origin_name':'Russia','origin_url':'https://hh.ru/search/vacancy?text=design'})
        app.save_letter(jid,'Мой актуальный текст')
        backup={'letter_style':'Кратко','jobs':[{'id':99,'url':'https://hh.ru/vacancy/123'}],
                'drafts':[{'job_id':99,'body':'Старый черновик','updated':'2026-10-01'}]}
        app.import_data({'format':'json','content':json.dumps(backup)})
        self.assertEqual(app.get_job(jid)['letter']['body'],'Мой актуальный текст')
        self.assertEqual(app.get_job(jid)['origin_name'],'Russia')
        self.assertEqual(app.setting('letter_style'),'Кратко')
        with app.connect() as db: db.execute('DELETE FROM drafts')
        app.import_data({'format':'json','content':json.dumps(backup)})
        self.assertEqual(app.get_job(jid)['letter']['body'],'Старый черновик')

    def test_letter_uses_style_and_preserves_reviewed_draft(self):
        jid=app.upsert({'url':'https://example.com/job/1','description':'Product Designer. '*30})
        app.put_setting('letter_style','My personal style')
        app.save_letter(jid,'Reviewed draft')
        with patch.object(app,'codex',return_value={'opening':'Updated draft','notes':''}) as ai:
            app.letter({'job_id':jid,'instruction':'Shorter'})
        self.assertIn('My personal style',ai.call_args.args[0])
        self.assertIn('Reviewed draft',ai.call_args.args[0])
        self.assertEqual(app.get_job(jid)['letter']['body'],'Updated draft')

    def test_api_blocks_untrusted_origins_and_static_secret(self):
        server=app.ThreadingHTTPServer(('127.0.0.1',0),app.Handler)
        app.PORT=server.server_port;app.ORIGIN=f'http://127.0.0.1:{app.PORT}';server.token=self.token
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        try:
            for headers in [{},{'Authorization':'Bearer '+self.token,'Origin':'https://evil.example'},{'Authorization':'Bearer '+self.token,'Host':'evil.example'}]:
                with self.assertRaises(HTTPError): urlopen(Request(app.ORIGIN+'/api/state',headers=headers))
            req=Request(app.ORIGIN+'/api/state',headers={'Authorization':'Bearer '+self.token})
            with urlopen(req) as response: self.assertIn('jobs',json.load(response))
            with self.assertRaises(HTTPError): urlopen(app.ORIGIN+'/local.json')
        finally:
            server.shutdown();server.server_close();thread.join()


if __name__ == '__main__': unittest.main()

class StatelessAssistantTests(unittest.TestCase):
    def test_assistant_only_uses_supplied_profile_and_form_ids(self):
        payload={'kind':'answers','profile':'Supplied CV','job':{'description':'Job details. '*20},'fields':[{'id':'real','label':'Name'}]}
        result={'answers':[{'field_id':'real','answer':'Name','needs_input':False,'explanation':''},{'field_id':'other','answer':'Bad','needs_input':False,'explanation':''}]}
        with patch.object(app,'codex',return_value=result) as ai, patch.object(app,'get_job',side_effect=AssertionError('Legacy journal read')), patch.object(app,'setting',side_effect=AssertionError('Legacy profile read')):
            value=app.assist(payload)
        self.assertEqual([a['field_id'] for a in value['answers']],['real'])
        self.assertIn('Supplied CV',ai.call_args.args[0])

    def test_assessment_rejects_invented_duplicate_id(self):
        payload={'kind':'assess','profile':'Supplied CV','job':{'description':'Job details. '*20},'peers':[{'id':'hh:1'}]}
        with patch.object(app,'codex',return_value={'verdict':'yes','summary':'Work','reason':'Fit','risk':'','duplicate_of':'invented'}):
            self.assertIsNone(app.assist(payload)['duplicate_of'])

class BatchTests(unittest.TestCase):
    def test_one_model_call_for_ten_jobs_and_profile_only_once(self):
        jobs=[{'id':f'job:{i}','url':f'https://example.com/jobs/{i}','title':'Designer','description':'Real job description. '*20} for i in range(10)]
        results={'jobs':[{'id':j['id'],'verdict':'yes','match_score':80,'summary':'Work','reason':'Fit','risk':'','duplicate_of':'invented'} for j in jobs]}
        with patch.object(app,'codex',return_value=results) as ai,patch.object(app,'fetch',side_effect=AssertionError('Unexpected fetch')):
            result=app.assess_batch({'profile':'UNIQUE_PROFILE','jobs':jobs})
        self.assertEqual(ai.call_count,1)
        self.assertEqual(ai.call_args.args[0].count('UNIQUE_PROFILE'),1)
        self.assertEqual(len(result['jobs']),10)
        self.assertTrue(all(j['assessment']['duplicate_of'] is None for j in result['jobs']))

    def test_missing_descriptions_are_not_assessed_and_do_not_fail_other_jobs(self):
        jobs=[{'id':'ok','url':'https://example.com/jobs/1','description':'Real description. '*20},{'id':'blocked','url':'https://example.com/jobs/2'}]
        with patch.object(app,'fetch',return_value='<html><nav>Login to continue</nav></html>'),patch.object(app,'codex',return_value={'jobs':[{'id':'ok','verdict':'yes','summary':'Work','reason':'Fit','risk':'','duplicate_of':None}]}) as ai:
            result=app.assess_batch({'profile':'CV','jobs':jobs})
        self.assertIn('assessment',result['jobs'][0]);self.assertIn('error',result['jobs'][1]);self.assertEqual(ai.call_count,1)
        self.assertNotIn('blocked',ai.call_args.args[0])

    def test_structured_description_and_batch_bounds(self):
        raw='<script type="application/ld+json">'+json.dumps({'@graph':[{'@type':'JobPosting','description':'<p>Trusted description. </p>'*20}]})+'</script>'
        with patch.object(app,'fetch',return_value=raw):
            self.assertIn('Trusted description',app.public_job_description({'url':'https://example.com/jobs/1'}))
        with self.assertRaises(ValueError):app.assess_batch({'profile':'CV','jobs':[{'id':str(i)} for i in range(11)]})
