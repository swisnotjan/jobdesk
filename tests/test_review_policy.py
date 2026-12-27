import sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from assessment_policy import normalize_review
class Policy(unittest.TestCase):
 def test_blocked_overrides_score(self):
  for kind in ['eligibility','seniority','role']:
   r=normalize_review({'verdict':'yes','match_score':96,'constraints':[{'kind':kind,'status':'blocked','reason':'Known conflict'}]})
   self.assertEqual(r['verdict'],'no');self.assertLessEqual(r['match_score'],49)
 def test_positive_headline_cannot_survive_a_confirmed_blocker(self):
  r=normalize_review({'verdict':'yes','match_score':90,'headline':'Apply now','constraints':[{'status':'blocked','reason':'No sponsorship'}]})
  self.assertEqual(r['headline'],'No sponsorship')
 def test_uncertainty_does_not_automatically_decide_verdict(self):
  for verdict,score in [('yes',90),('maybe',65),('no',30)]:
   r=normalize_review({'verdict':verdict,'match_score':score,'constraints':[{'kind':'eligibility','status':'unknown','reason':'Context dependent'}]})
   self.assertEqual(r['verdict'],verdict)
 def test_score_agrees_with_decision(self):
  for verdict,score,expected in [('yes',10,80),('maybe',95,79),('no',90,49)]:
   self.assertEqual(normalize_review({'verdict':verdict,'match_score':score})['match_score'],expected)
 def test_analysis_preserves_independent_paragraphs(self):
  r=normalize_review({'analysis':'one\n\ntwo\n\nthree\n\nfour','headline':' Apply  for this reason\n','verdict':'yes'})
  self.assertEqual(len(r['analysis'].split('\n\n')),4);self.assertEqual(r['headline'],'Apply for this reason')
 def test_segment_emphasis_is_assembled_without_matching_or_rewriting(self):
  r=normalize_review({'paragraphs':[[{'text':'Check ','bold':False},{'text':'visa support','bold':True},{'text':' first.','bold':False}],[{'text':'Second paragraph.','bold':False}]],'verdict':'maybe'})
  self.assertEqual(r['analysis'],'Check **visa support** first.\n\nSecond paragraph.');self.assertNotIn('paragraphs',r)
 def test_emphasis_keeps_spaces_and_caps_visual_noise(self):
  r=normalize_review({'paragraphs':[[{'text':' important ','bold':True} for _ in range(7)]],'verdict':'yes'})
  self.assertEqual(r['analysis'].count('**'),14)
 def test_paragraph_boundaries_and_phrase_only_emphasis(self):
  r=normalize_review({'paragraphs':[[{'text':'First\nline.','bold':False}],[{'text':'A whole sentence must not become bold.','bold':True}],[{'text':'100 million users','bold':True}]],'headline':'Подавайся: Подходят задачи.','verdict':'yes'})
  self.assertEqual(r['analysis'],'First line.\n\nA whole sentence must not become bold.\n\n**100 million users**')
  self.assertEqual(r['headline'],'Подходят задачи')
 def test_literal_newlines_and_five_paragraphs(self):
  r=normalize_review({'analysis':r'One.\n\nTwo.\n\nThree.\n\nFour.\n\nFive.','verdict':'yes'})
  self.assertEqual(r['analysis'].split('\n\n'),['One.','Two.','Three.','Four.','Five.'])
 def test_missing_segment_spacing_is_recovered(self):
  r=normalize_review({'paragraphs':[[{'text':'Нужен','bold':False},{'text':'английский B2','bold':True},{'text':'для работы.','bold':False}]],'verdict':'yes'})
  self.assertEqual(r['analysis'],'Нужен **английский B2** для работы.')
 def test_no_arbitrary_foreign_country_block(self):
  r=normalize_review({'verdict':'yes','match_score':86,'constraints':[]});self.assertEqual(r['verdict'],'yes')
if __name__=='__main__':unittest.main()
