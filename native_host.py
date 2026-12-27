#!/usr/bin/env python3
"""Browser-owned bootstrap. Only framed JSON is ever written to stdout."""
import fcntl
import json
import os
from pathlib import Path
import struct
import subprocess
import shutil
import sys
import traceback

ROOT=Path(sys.executable).resolve().parent if getattr(sys,'frozen',False) else Path(__file__).resolve().parent
os.environ['PATH']=os.pathsep.join(dict.fromkeys(['/opt/homebrew/bin','/usr/local/bin',str(Path(sys.executable).parent),'/usr/bin','/bin',os.environ.get('PATH','')]))
from launcher import DATA, ensure_service


def read_exact(count):
    value=b''
    while len(value)<count:
        piece=sys.stdin.buffer.read(count-len(value))
        if not piece:return None
        value+=piece
    return value


def main():
    allowed=json.loads((DATA.parent/'native-origins.json').read_text())
    if len(sys.argv)<2 or sys.argv[1] not in allowed:return 1
    DATA.mkdir(parents=True,exist_ok=True)
    while True:
        header=read_exact(4)
        if header is None:return 0
        size=struct.unpack('=I',header)[0]
        if not 0<size<=65536:return 1
        raw=read_exact(size)
        if raw is None:return 1
        try:
            request=json.loads(raw)
            if request.get('action') not in ('connect','login'):raise ValueError('Unsupported companion action.')
            if request['action']=='login':
                binary=Path(getattr(sys,'_MEIPASS',ROOT))/'vendor/codex'
                with (DATA/'codex-login.log').open('a') as log:
                    subprocess.Popen([str(binary) if binary.exists() else shutil.which('codex') or '/opt/homebrew/bin/codex','login'],stdout=log,stderr=log,stdin=subprocess.DEVNULL,start_new_session=True)
                result={'value':{'opened':True}}
                encoded=json.dumps(result).encode();sys.stdout.buffer.write(struct.pack('=I',len(encoded))+encoded);sys.stdout.buffer.flush();continue
            with (DATA/'bootstrap.lock').open('a') as lock:
                fcntl.flock(lock,fcntl.LOCK_EX)
                response=ensure_service()
            result={'value':response}
        except Exception as error:
            (DATA/'companion-error.log').write_text(traceback.format_exc())
            result={'error':str(error),'code':'companion_start_failed'}
        encoded=json.dumps(result).encode()
        sys.stdout.buffer.write(struct.pack('=I',len(encoded))+encoded)
        sys.stdout.buffer.flush()

if __name__=='__main__':sys.exit(main())
