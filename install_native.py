"""One-time per-user macOS installation. Never modifies the browser journal."""
import argparse
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request,urlopen

HOST='com.jobdesk.companion'
HOME=Path.home()
SUPPORT=HOME/'Library/Application Support/Jobdesk'
DIA=HOME/'Library/Application Support/Dia/User Data'


def extension_ids(root):
    ids=set()
    for filename in ('Preferences','Secure Preferences'):
        for file in DIA.glob('*/'+filename):
            try:
                settings=json.loads(file.read_text()).get('extensions',{}).get('settings',{})
                for identity,value in settings.items():
                    path=Path(value.get('path','')).expanduser()
                    manifest=value.get('manifest',{})
                    if path.is_absolute() and (path/'manifest.json').is_file():
                        try:manifest=json.loads((path/'manifest.json').read_text())
                        except (OSError,ValueError):pass
                    if path.resolve()==(root/'extension').resolve() or not (root/'extension').exists() and manifest.get('name')=='Jobdesk':ids.add(identity)
            except (OSError,ValueError):pass
    return sorted(ids)


def install(identity=None):
    source=Path(sys.executable).resolve().parents[2] if getattr(sys,'frozen',False) else Path(__file__).resolve().parent/'Install Jobdesk.app'
    root=source.parent
    ids=[identity] if identity else extension_ids(root)
    if not ids or any(len(i)!=32 or any(c not in 'abcdefghijklmnop' for c in i) for i in ids):
        raise ValueError('Install the Jobdesk extension in Dia first, then open this installer again.')
    if not source.exists():raise ValueError('The packaged companion is missing.')
    data=SUPPORT/'data'
    for database in (data/'jobs.sqlite',root/'data/jobs.sqlite'):
        if database.exists():
            with sqlite3.connect(database) as db:
                if db.execute("SELECT 1 FROM tasks WHERE state='running'").fetchone():raise ValueError('Jobdesk is finishing a task. Run setup again after it finishes.')
    SUPPORT.mkdir(parents=True,exist_ok=True);os.chmod(SUPPORT,0o700)
    data.mkdir(exist_ok=True);os.chmod(data,0o700)
    target=SUPPORT/'Jobdesk Companion.app'
    temporary=SUPPORT/'Jobdesk Companion.installing.app'
    if temporary.exists():shutil.rmtree(temporary)
    shutil.copytree(source,temporary,symlinks=True)
    previous=SUPPORT/'Jobdesk Companion.previous.app'
    if previous.exists():shutil.rmtree(previous)
    # Stop before replacing the bundle: a running process may retain a deleted cwd.
    token_file=data/'token'
    if token_file.exists():
        headers={'Authorization':'Bearer '+token_file.read_text().strip(),'Content-Type':'application/json'}
        try:
            with urlopen(Request('http://127.0.0.1:18765/api/stop',data=b'{}',headers=headers),timeout=4) as response:json.load(response)
        except HTTPError as error:raise ValueError('Jobdesk is finishing a task. Try setup again after it finishes.') from error
        except OSError:pass  # No running companion or it already stopped.
        else:
            for _ in range(40):
                try:
                    with urlopen(Request('http://127.0.0.1:18765/api/health',headers=headers),timeout=.5):pass
                except OSError:break
                time.sleep(.1)
            else:raise ValueError('Jobdesk could not stop for the update. Try setup again shortly.')
    if target.exists():target.rename(previous)
    temporary.rename(target)
    # Preserve IDs of existing runtime tasks; do not import legacy job/application tables.
    old=root/'data/jobs.sqlite'
    if old.exists() and not (data/'jobs.sqlite').exists():
        with sqlite3.connect(old) as src,sqlite3.connect(data/'jobs.sqlite') as dst:
            dst.execute("CREATE TABLE tasks(id INTEGER PRIMARY KEY,kind TEXT NOT NULL,payload TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'queued',result TEXT,error TEXT NOT NULL DEFAULT '',created TEXT NOT NULL,updated TEXT NOT NULL)")
            dst.executemany('INSERT INTO tasks VALUES(?,?,?,?,?,?,?,?)',src.execute("SELECT id,kind,payload,state,result,error,created,updated FROM tasks WHERE kind='assist' AND state IN ('done','failed')").fetchall())
    for name in ('token','reader-browsers'):
        original=root/'data'/name;destination=data/name
        if original.exists() and not destination.exists():
            if original.is_dir():shutil.copytree(original,destination,symlinks=True)
            else:shutil.copy2(original,destination);os.chmod(destination,0o600)
    origins=['chrome-extension://'+i+'/' for i in ids]
    (SUPPORT/'native-origins.json').write_text(json.dumps(origins))
    # Dia uses the Chrome-compatible native-host registry, independently of its profile directory.
    folder=HOME/'Library/Application Support/Google/Chrome/NativeMessagingHosts';folder.mkdir(parents=True,exist_ok=True)
    manifest={'name':HOST,'description':'Jobdesk local companion','path':str(target/'Contents/MacOS/jobdesk'),'type':'stdio','allowed_origins':origins}
    file=folder/(HOST+'.json');file.write_text(json.dumps(manifest,indent=2));os.chmod(file,0o600)
    if previous.exists():shutil.rmtree(previous)
    return 'Jobdesk is installed. Return to the sidebar; it will connect automatically.'


def main():
    parser=argparse.ArgumentParser();parser.add_argument('--extension-id');parser.add_argument('--no-ui',action='store_true')
    arguments=[a for a in sys.argv[1:] if a!='--install']
    args=parser.parse_args(arguments)
    try:
        result=install(args.extension_id);status=0
    except Exception as error:result=str(error);status=1
    if args.no_ui:print(result)
    else:
        script='on run argv\ndisplay dialog (item 1 of argv) with title "Jobdesk" buttons {"OK"} default button "OK"\nend run'
        subprocess.run(['/usr/bin/osascript','-e',script,result],check=False)
    return status

if __name__=='__main__':sys.exit(main())
