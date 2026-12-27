"""Single packaged executable: installer, browser-launched bridge, helper and reader."""
import os
from pathlib import Path
import sys

if getattr(sys,'frozen',False):
    os.environ.setdefault('JOBDESK_DATA',str(Path.home()/'Library/Application Support/Jobdesk/data'))
os.environ['PATH']='/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:'+os.environ.get('PATH','')
mode=sys.argv[1] if len(sys.argv)>1 else '--install'
if mode=='--usage':
    import json
    from usage import usage_summary
    def main():
        print(json.dumps(usage_summary(),ensure_ascii=False,indent=2))
        return 0
elif mode=='--serve':
    from server import main
elif mode in ('--reader','--diagnose'):
    from read_jobs import cli as main
elif mode=='--install-browser':
    os.environ['PLAYWRIGHT_BROWSERS_PATH']=str(Path(os.environ['JOBDESK_DATA'])/'reader-browsers')
    sys.argv=['playwright','install','chromium','--only-shell']
    from playwright.__main__ import main
elif mode=='--install':
    from install_native import main
else:
    from native_host import main
sys.exit(main())
