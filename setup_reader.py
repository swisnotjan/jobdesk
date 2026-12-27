#!/usr/bin/env python3
"""Install the optional local page reader; never run a page or an AI request."""
import os
from pathlib import Path
import subprocess
import venv
ROOT = Path(__file__).resolve().parent
DATA=Path(os.environ.get('JOBDESK_DATA',ROOT/'data')).resolve()
runtime = DATA / 'reader-runtime'
if not (runtime / 'bin' / 'python').exists():
    venv.EnvBuilder(with_pip=True).create(runtime)
python = str(runtime / 'bin' / 'python')
subprocess.run([python, '-m', 'pip', 'install', 'playwright==1.64.1'], check=True)
env = dict(os.environ, PLAYWRIGHT_BROWSERS_PATH=str(DATA / 'reader-browsers'))
subprocess.run([python, '-m', 'playwright', 'install', 'chromium', '--only-shell'], check=True, env=env)
print('Background reader installed.')
