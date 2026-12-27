"""Local, human-readable backlog. Saving never schedules AI work."""
from datetime import datetime, timezone
import fcntl
import os
from pathlib import Path
import re


def append_note(data, payload):
    text = str(payload.get('text', '')).strip()
    identity = str(payload.get('id', ''))
    if not text or len(text) > 10000 or not re.fullmatch(r'[0-9a-f-]{36}', identity):
        raise ValueError('Write a note of up to 10,000 characters.')
    data = Path(data)
    data.mkdir(parents=True, exist_ok=True)
    path = data / 'FEEDBACK.md'
    marker = '<!-- note:' + identity + ' -->'
    # Codex should take the same lock when removing implemented entries.
    with (data / 'feedback.lock').open('a') as lock:
        os.chmod(lock.name, 0o600)
        fcntl.flock(lock, fcntl.LOCK_EX)
        existing = path.read_text() if path.exists() else ''
        if marker not in existing:
            stamp = datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')
            with path.open('a', encoding='utf-8') as output:
                os.chmod(path, 0o600)
                if not existing:
                    output.write('# Jobdesk — bugs & ideas\n\nPending notes. Review only when explicitly requested in the Codex chat.\n')
                output.write('\n## ' + stamp + '\n' + marker + '\n\n' + text + '\n')
                output.flush()
                os.fsync(output.fileno())
    return {'saved': True}
