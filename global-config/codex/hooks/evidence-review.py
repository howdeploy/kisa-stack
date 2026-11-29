import hashlib
import json
import os
import re
import stat
import sys
import tempfile
from pathlib import Path


VERIFY_COMMAND = re.compile(
    r"(?:^|&&|\n)\s*(?:"
    r"git\s+diff\s+--check|cargo\s+(?:build|check|test)|go\s+(?:build|test)|"
    r"(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:build|check|test|typecheck|lint)|"
    r"(?:python3?\s+-m\s+)?(?:pytest|unittest)|"
    r"(?:curl|wget)\s+[^;\n]*(?:localhost|127\.0\.0\.1)"
    r")\b"
)
ERROR_OUTPUT = re.compile(
    r"(?im)^[ \t]*(?:fatal:|error(?:\[[A-Z]\d+\])?:|"
    r"Traceback \(most recent call last\):|"
    r"Process exited with code -?[1-9]\d*\b|"
    r"(?:bash|sh|zsh):[^\n]*(?:command not found|permission denied))"
)
READY = re.compile(
    r"\b(?:готово|готов[аы]?|исправил[аи]?|исправлен[аоы]?|починил[аи]?|"
    r"устранил[аи]?|сделал[аи]?|добавил[аи]?|внедрил[аи]?|"
    r"настроил[аи]?|подключил[аи]?|запустил[аи]?|работает|resolved|implemented|fixed|done)\b",
    re.IGNORECASE,
)
EVIDENCE = re.compile(
    r"(?im)^[ \t]*(?:[-*][ \t]+)?\**(?:Проверка|Verification)\**"
    r"[ \t]*[:—–-]\**[ \t]+\**[^\s*]"
)

PROMPTS = {
    "edit": "Сверь правку с исходным запросом. Какой пользовательский сценарий она "
    "меняет и какой факт сможет подтвердить это в доступных пределах?",
    "error": "Вывод содержит признак ошибки. Определи, к какому действию он относится, "
    "и выбери следующий шаг по наблюдаемой причине. При повторе проверь, "
    "что прошлое исправление попало в используемую сборку или процесс.",
    "check": "Что именно подтвердила эта проверка и что остаётся открытым? "
    "Сверь проверенный сценарий, цель и среду с исходным запросом.",
}


def marker_prefix(event):
    ids = (event.get("session_id"), event.get("turn_id"))
    if any(not isinstance(value, str) or not value for value in ids):
        return None
    directory = Path(tempfile.gettempdir()) / f"codex-evidence-review-{os.getuid()}"
    directory.mkdir(mode=0o700, exist_ok=True)
    info = directory.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise PermissionError("evidence state requires a private directory")
    digest = hashlib.sha256(json.dumps(ids).encode()).hexdigest()
    return directory / digest


def post_tool_use(event):
    tool = event.get("tool_name")
    response = event.get("tool_response")
    if tool == "apply_patch" and isinstance(response, str):
        if response.startswith("Success. Updated the following files:"):
            return "edit"
    if tool != "Bash":
        return None

    tool_input = event.get("tool_input")
    command = tool_input.get("command") if isinstance(tool_input, dict) else None
    if isinstance(response, dict):
        exit_code = response.get("exit_code")
        if type(exit_code) is int and exit_code != 0:
            return "error"
        response = response.get("output")
    # shortcut: Bash no-status results use explicit diagnostics, switch to exit codes when the hook payload exposes them.
    if isinstance(response, str) and ERROR_OUTPUT.search(response):
        return "error"
    if isinstance(command, str) and VERIFY_COMMAND.search(command):
        return "check"
    return None


def review(event):
    if event.get("model") != "gpt-6.2-sol":
        return {}

    name = event.get("hook_event_name")
    if name == "PostToolUse":
        kind = post_tool_use(event)
        if not kind:
            return {}
        marker = marker_prefix(event)
        if marker is None:
            return {}
        try:
            marker.with_suffix(f".{kind}").touch(mode=0o600, exist_ok=False)
        except FileExistsError:
            return {}
        return {"hookSpecificOutput": {"hookEventName": name, "additionalContext": PROMPTS[kind]}}

    if name != "Stop":
        return {}
    marker = marker_prefix(event)
    if marker is None:
        return {}
    reviewed_work = marker.with_suffix(".edit").exists() or marker.with_suffix(".check").exists()
    for kind in PROMPTS:
        marker.with_suffix(f".{kind}").unlink(missing_ok=True)
    if not reviewed_work or event.get("stop_hook_active"):
        return {}

    message = event.get("last_assistant_message")
    if not isinstance(message, str) or not READY.search(message) or EVIDENCE.search(message):
        return {}
    return {
        "decision": "block",
        "reason": "Перед финалом сверь заявление о готовности с исходным запросом и "
        "фактическим результатом. Если формат ответа допускает, добавь строку "
        "«Проверка — …» с конкретным наблюдением или сценарием, который ещё ждёт "
        "приёмки. Соблюдай уже заданный формат и разрешения на проверки.",
    }


if __name__ == "__main__":
    try:
        payload = json.load(sys.stdin)
        print(json.dumps(review(payload) if isinstance(payload, dict) else {}, ensure_ascii=False))
    except (OSError, ValueError) as error:
        print(f"Evidence review hook: {error}", file=sys.stderr)
        print("{}")
