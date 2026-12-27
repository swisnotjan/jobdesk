"""Append-only, local token accounting. Never stores prompts or model answers."""
import json
import os
from pathlib import Path
import threading
from datetime import datetime, timezone

_PATH = Path(os.environ.get('JOBDESK_DATA', Path(__file__).resolve().parent / 'data')) / 'ai-usage.jsonl'
_LOCK = threading.Lock()
_FIELDS = ('input_tokens', 'cached_input_tokens', 'output_tokens', 'reasoning_output_tokens', 'cache_write_input_tokens')
_ERROR = False


def record_usage(stdout, model, kind, seconds, success):
    global _ERROR
    totals = {}
    if isinstance(stdout, bytes):
        stdout = stdout.decode('utf-8', errors='replace')
    for line in str(stdout or '').splitlines():
        try:
            event = json.loads(line)
        except (ValueError, TypeError):
            continue
        if not isinstance(event, dict) or event.get('type') != 'turn.completed' or not isinstance(event.get('usage'), dict):
            continue
        for key in _FIELDS:
            value = event['usage'].get(key)
            if isinstance(value, int) and not isinstance(value, bool) and value >= 0:
                totals[key] = totals.get(key, 0) + value
    row = {'at': datetime.now(timezone.utc).isoformat(), 'model': model, 'kind': kind,
           'seconds': round(seconds, 2), 'success': bool(success),
           'metered': all(key in totals for key in ('input_tokens', 'output_tokens')), **totals}
    try:
        with _LOCK:
            _PATH.parent.mkdir(parents=True, exist_ok=True)
            with _PATH.open('a', encoding='utf-8') as stream:
                stream.write(json.dumps(row, ensure_ascii=False) + '\n')
            _PATH.chmod(0o600)
        _ERROR = False
    except OSError:
        _ERROR = True  # Accounting failures must not discard a completed application task.


def usage_summary():
    result = {'calls': 0, 'unmetered': 0, 'failed': 0, 'input_tokens': 0,
              'cached_input_tokens': 0, 'output_tokens': 0, 'since': '', 'groups': {}, 'storage_error': _ERROR}
    try:
        with _LOCK:
            if not _PATH.exists():
                return result
            with _PATH.open(encoding='utf-8') as stream:
                for line in stream:
                    try:
                        row = json.loads(line)
                    except ValueError:
                        continue
                    if not isinstance(row, dict) or not row.get('at'):
                        continue
                    result['calls'] += 1
                    result['since'] = result['since'] or row['at']
                    result['unmetered'] += not row.get('metered', False)
                    result['failed'] += not row.get('success', False)
                    key = str(row.get('model', 'Unknown')) + ' · ' + str(row.get('kind', 'Unknown'))
                    group = result['groups'].setdefault(key, {'calls': 0, 'input_tokens': 0, 'output_tokens': 0})
                    group['calls'] += 1
                    for field in ('input_tokens', 'cached_input_tokens', 'output_tokens'):
                        value = row.get(field)
                        if isinstance(value, int) and value >= 0:
                            result[field] += value
                            if field in group:
                                group[field] += value
    except OSError:
        result['storage_error'] = True
    return result
