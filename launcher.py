#!/usr/bin/env python3
"""On-demand companion startup shared by Native Messaging and the legacy launcher."""
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from urllib.request import Request,urlopen

ROOT=Path(__file__).resolve().parent
DATA=Path(os.environ.get('JOBDESK_DATA',ROOT/'data')).resolve()
BASE='http://127.0.0.1:18765'
from component_version import COMPANION_VERSION


def health():
    token_file=DATA/'token'
    if not token_file.exists():return None
    try:
        token=token_file.read_text().strip()
        with urlopen(Request(BASE+'/api/health',headers={'Authorization':'Bearer '+token}),timeout=2) as response:
            return json.load(response)
    except OSError:return None


def ensure_service():
    DATA.mkdir(parents=True,exist_ok=True)
    os.chmod(DATA,0o700)
    env={**os.environ,'JOBDESK_DATA':str(DATA),'JOBDESK_READER_READY':'1'}
    existing=health()
    if existing and existing.get('companion_version')==COMPANION_VERSION and existing.get('reader_launch_checked') and existing.get('data_root')==str(DATA):
        return {'base':BASE,'token':(DATA/'token').read_text().strip(),'health':existing}
    with (DATA/'service.log').open('a') as log:
        frozen=getattr(sys,'frozen',False)
        if not list((DATA/'reader-browsers').glob('chromium_headless_shell-*')) or not frozen and not (DATA/'reader-runtime'/'bin'/'python').exists():
            command=[sys.executable,'--install-browser'] if frozen else [sys.executable,str(ROOT/'setup_reader.py')]
            subprocess.run(command,env=env,stdout=log,stderr=log,check=True,timeout=240)
        reader_command=[sys.executable,'--diagnose'] if frozen else [str(DATA/'reader-runtime'/'bin'/'python'),str(ROOT/'read_jobs.py'),'--diagnose']
        diagnostic=subprocess.run(reader_command,env=env,stdout=log,stderr=log,timeout=40)
        if diagnostic.returncode:raise ValueError('The background browser could not start. Reinstall the Jobdesk companion. Your jobs are kept.')
        if existing:
            token=(DATA/'token').read_text().strip()
            try:
                with urlopen(Request(BASE+'/api/stop',data=b'{}',headers={'Authorization':'Bearer '+token,'Content-Type':'application/json'}),timeout=3) as response:json.load(response)
            except OSError:raise ValueError('The companion is finishing an earlier task. It will reconnect shortly.')
            for _ in range(30):
                if not health():break
                time.sleep(.1)
        subprocess.Popen([sys.executable,'--serve'] if frozen else [sys.executable,str(ROOT/'server.py')],cwd=DATA,env=env,stdout=log,stderr=log,stdin=subprocess.DEVNULL,start_new_session=True)
        for _ in range(60):
            value=health()
            if value and value.get('companion_version')==COMPANION_VERSION and value.get('data_root')==str(DATA) and value.get('reader_launch_checked'):
                return {'base':BASE,'token':(DATA/'token').read_text().strip(),'health':value}
            time.sleep(.1)
    raise ValueError('The companion could not connect. Reinstall it; your browser journal is kept.')


def main():
    try:ensure_service()
    except Exception as error:
        print(str(error));return 1
    print('Jobdesk connected. You can close this window.');return 0

if __name__=='__main__':sys.exit(main())
