"""Build the macOS installer; no personal data or credentials are bundled."""
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
import zipfile
from component_version import COMPANION_VERSION
ROOT=Path(__file__).resolve().parent
BUILD=ROOT/'data/companion-build'
BUILD.mkdir(parents=True,exist_ok=True)
python=ROOT/'data/reader-runtime/bin/python'
codex=Path('/opt/homebrew/lib/node_modules/@openai/codex/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex')
if not codex.exists():raise SystemExit('Codex CLI macOS arm64 binary is required to build this target.')
env={**os.environ,'PYINSTALLER_CONFIG_DIR':str(BUILD/'cache')}
cmd=[str(python),'-m','PyInstaller','--noconfirm','--clean','--onedir','--windowed','--osx-bundle-identifier','com.jobdesk.installer','--name','jobdesk','--distpath',str(BUILD/'dist'),'--workpath',str(BUILD/'work'),'--specpath',str(BUILD),'--collect-all','playwright','--add-data',str(ROOT/'extension/browser.js')+':extension','--add-data',str(ROOT/'CODEX-LICENSE')+':vendor','--add-binary',str(codex)+':vendor',str(ROOT/'component_entry.py')]
subprocess.run(cmd,cwd=ROOT,env=env,check=True)
app=ROOT/'Install Jobdesk.app'
if app.exists():shutil.rmtree(app)
shutil.copytree(BUILD/'dist/jobdesk.app',app,symlinks=True)
contents=app/'Contents'
with (contents/'Info.plist').open('rb') as f:info=plistlib.load(f)
info.update({'CFBundleName':'Install Jobdesk','CFBundleDisplayName':'Install Jobdesk','CFBundleVersion':str(COMPANION_VERSION),'CFBundleShortVersionString':'1.0.26','LSUIElement':True,'LSMinimumSystemVersion':'13.0'})
with (contents/'Info.plist').open('wb') as f:plistlib.dump(info,f)
subprocess.run(['/usr/bin/codesign','--force','--sign','-',str(app)],check=True)
# ditto preserves the executable bits and bundle symlinks used by Python.framework.
subprocess.run(['/usr/bin/ditto','-c','-k','--sequesterRsrc','--keepParent',str(app),str(ROOT/'extension/companion-installer.zip')],check=True)
print('Companion installer built for macOS Apple Silicon.')
