#!/usr/bin/env python3
"""Manage Shoji Desktop work-mode presets over user systemd services."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

CONFIG_PATH = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "shoji-shell" / "work-modes.json"

MANAGED_SERVICES = [
    {"unit": "alice-local-voice.service", "label": "Голос Mini 1 · GigaAM", "group": "Голос и модели", "description": "Локальный wake-word и распознавание речи (~2.3 ГБ RAM)"},
    {"unit": "alice-agent-speech.service", "label": "Синтез речи Mini 1 · TTS", "group": "Голос и модели", "description": "Озвучка ответов на колонку и LED-индикация"},
    {"unit": "animates-speech.service", "label": "Голос Ani · ASR / Silero TTS", "group": "Голос и модели", "description": "Локальное распознавание и синтез речи для Ani"},
    {"unit": "openshell-qwen-relay.service", "label": "OpenShell · Qwen Relay", "group": "Голос и модели", "description": "Локальный relay для Qwen"},
    {"unit": "hermes-gateway.service", "label": "Hermes Agent Gateway", "group": "Голос и модели", "description": "Шлюз фонового агента Hermes"},
    {"unit": "mini1-homeassistant.service", "label": "Home Assistant", "group": "Умный дом", "description": "Локальный сервер умного дома (Docker)"},
    {"unit": "kisa-ha-music.service", "label": "Музыкальный спектр HA", "group": "Умный дом", "description": "Синхронизация спектра музыки с Home Assistant"},
    {"unit": "lilygo-home.service", "label": "LilyGO HOME", "group": "Умный дом", "description": "Вывод телеметрии умного дома на LilyGO"},
    {"unit": "divoom-agent-messages.service", "label": "Divoom · Сообщения", "group": "Фоновые сервисы", "description": "Показ сообщений агентов на Divoom"},
    {"unit": "divoom-frame-preset-1.service", "label": "Divoom · Экран", "group": "Фоновые сервисы", "description": "Фоновый пресет экрана Divoom"},
    {"unit": "divoom-hermes-tunnel.service", "label": "Divoom · Туннель", "group": "Фоновые сервисы", "description": "Обратный SSH-туннель для Divoom"},
    {"unit": "samsung-lampac.service", "label": "Samsung TV · Lampac", "group": "Фоновые сервисы", "description": "Медиа-бэкенд Lampac для ТВ"},
    {"unit": "samsung-youtube.service", "label": "Samsung TV · YouTube", "group": "Фоновые сервисы", "description": "Потоки YouTube для Samsung Lampa"},
    {"unit": "suwayomi.service", "label": "Suwayomi · Манга", "group": "Фоновые сервисы", "description": "Локальный сервер библиотеки манги"},
]

MANAGED_UNIT_SET = {item["unit"] for item in MANAGED_SERVICES}

DEFAULT_PRESETS = [
    {
        "id": "performance",
        "name": "Производительность",
        "description": "Отключает локальные модели, голос и лишние фоновые сервисы ради максимума RAM/CPU/VRAM, оставляя Divoom активным",
        "builtin": True,
        "services": [
            "divoom-agent-messages.service",
            "divoom-frame-preset-1.service",
            "divoom-hermes-tunnel.service",
        ],
    },
    {
        "id": "smart-home",
        "name": "Умный дом",
        "description": "Запускает Home Assistant, TTS, распознавание речи GigaAM/Ani, интеграции умного дома и Divoom",
        "builtin": True,
        "services": [
            "mini1-homeassistant.service",
            "alice-local-voice.service",
            "alice-agent-speech.service",
            "animates-speech.service",
            "kisa-ha-music.service",
            "lilygo-home.service",
            "hermes-gateway.service",
            "divoom-agent-messages.service",
            "divoom-frame-preset-1.service",
            "divoom-hermes-tunnel.service",
        ],
    },
    {
        "id": "full",
        "name": "Полный",
        "description": "Все локальные модели, умный дом, Divoom и медиа-сервисы работают",
        "builtin": True,
        "services": [item["unit"] for item in MANAGED_SERVICES],
    },
]


def sanitize_presets(raw):
    if not isinstance(raw, list) or not raw:
        return [dict(item, services=list(item["services"])) for item in DEFAULT_PRESETS]
    result = []
    seen = set()
    for entry in raw:
        if not isinstance(entry, dict):
            continue
        pid = str(entry.get("id", "")).strip()
        name = str(entry.get("name", "")).strip()
        if not pid or not name or pid in seen:
            continue
        seen.add(pid)
        services = [u for u in (entry.get("services") or []) if isinstance(u, str) and u in MANAGED_UNIT_SET]
        result.append({
            "id": pid,
            "name": name,
            "description": str(entry.get("description", "")).strip(),
            "builtin": bool(entry.get("builtin", False)),
            "services": list(dict.fromkeys(services)),
        })
    return result if result else [dict(item, services=list(item["services"])) for item in DEFAULT_PRESETS]


def load_config():
    if CONFIG_PATH.is_file():
        try:
            data = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("presets"), list):
                presets = sanitize_presets(data["presets"])
                saved_active = str(data.get("activePresetId", "")).strip()
                if saved_active and not any(p["id"] == saved_active for p in presets):
                    saved_active = ""
                return presets, saved_active
        except (OSError, json.JSONDecodeError):
            pass
    return [dict(item, services=list(item["services"])) for item in DEFAULT_PRESETS], ""


def load_presets():
    presets, _ = load_config()
    return presets


def save_config(presets, active_preset_id=None):
    clean = sanitize_presets(presets)
    if active_preset_id is None:
        _, existing_active = load_config()
        active_preset_id = existing_active
    active_preset_id = str(active_preset_id or "").strip()
    if active_preset_id and not any(p["id"] == active_preset_id for p in clean):
        active_preset_id = ""
    CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(
        {"version": 1, "activePresetId": active_preset_id, "presets": clean},
        ensure_ascii=False,
        indent=2,
    ) + "\n"
    temp = None
    try:
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=CONFIG_PATH.parent, delete=False, suffix=".tmp") as handle:
            temp = Path(handle.name)
            handle.write(payload)
        os.replace(temp, CONFIG_PATH)
        temp = None
    finally:
        if temp is not None:
            temp.unlink(missing_ok=True)
    return clean, active_preset_id


def query_states():
    units = [item["unit"] for item in MANAGED_SERVICES]
    states = {
        u: {
            "active": False,
            "state": "unknown",
            "subState": "",
            "loaded": False,
            "enabled": False,
            "failed": False,
            "conditionUnmet": False,
        }
        for u in units
    }
    try:
        output = subprocess.check_output(
            [
                "systemctl",
                "--user",
                "show",
                *units,
                "--no-pager",
                "--property=Id,LoadState,ActiveState,SubState,UnitFileState,ConditionResult,Result",
            ],
            text=True,
            stderr=subprocess.DEVNULL,
            timeout=5,
        )
    except (OSError, subprocess.SubprocessError):
        return states
    for block in output.strip().split("\n\n"):
        fields = dict(line.split("=", 1) for line in block.splitlines() if "=" in line)
        unit = fields.get("Id")
        if unit in states:
            active_state = fields.get("ActiveState", "unknown")
            sub_state = fields.get("SubState", "")
            load_state = fields.get("LoadState", "not-found")
            unit_file_state = fields.get("UnitFileState", "")
            condition_result = fields.get("ConditionResult", "")
            result = fields.get("Result", "")
            loaded = load_state == "loaded"
            failed = active_state == "failed" or (
                active_state == "activating" and sub_state == "auto-restart"
            )
            condition_unmet = loaded and active_state == "inactive" and condition_result == "no"
            active = (active_state in ("active", "reloading")) or (
                active_state == "activating" and sub_state != "auto-restart"
            )
            display_state = (
                "failed"
                if failed
                else "condition-unmet"
                if condition_unmet
                else active_state
            )
            states[unit] = {
                "active": active,
                "state": display_state,
                "subState": sub_state,
                "result": result,
                "loaded": loaded,
                "enabled": unit_file_state in ("enabled", "enabled-runtime"),
                "failed": failed,
                "conditionUnmet": condition_unmet,
            }
    return states


def resolve_active_preset(presets, states, saved_active_id=""):
    loaded_units = {u for u, info in states.items() if info["loaded"]}
    running_units = {u for u, info in states.items() if info["loaded"] and info["active"]}
    enabled_units = {u for u, info in states.items() if info["loaded"] and info["enabled"]}

    saved_preset = next((p for p in presets if p["id"] == saved_active_id), None) if saved_active_id else None

    # 1. Exact runtime match (prefer saved preset if multiple presets share the same services).
    if saved_preset is not None and (set(saved_preset["services"]) & loaded_units) == running_units:
        return saved_preset["id"]
    for preset in presets:
        if (set(preset["services"]) & loaded_units) == running_units:
            return preset["id"]

    # 2. Fall back to the saved active preset (handles failed/starting units after boot).
    if saved_preset is not None:
        return saved_preset["id"]

    # 3. Initial state before any preset was saved: match enabled autostart units.
    for preset in presets:
        if (set(preset["services"]) & loaded_units) == enabled_units:
            return preset["id"]

    return ""


def build_status(presets=None, saved_active_id=None, message="", error=""):
    if presets is None or saved_active_id is None:
        loaded_presets, loaded_active = load_config()
        if presets is None:
            presets = loaded_presets
        if saved_active_id is None:
            saved_active_id = loaded_active
    states = query_states()
    active_preset = resolve_active_preset(presets, states, saved_active_id)
    return {
        "presets": presets,
        "services": MANAGED_SERVICES,
        "states": states,
        "activePresetId": active_preset,
        "savedPresetId": saved_active_id,
        "message": message,
        "error": error,
    }


def apply_preset(preset_id):
    presets, saved_active_id = load_config()
    preset = next((p for p in presets if p["id"] == preset_id), None)
    if preset is None:
        return build_status(presets, saved_active_id, error="Пресет не найден")
    states = query_states()
    loaded_units = [item["unit"] for item in MANAGED_SERVICES if states[item["unit"]]["loaded"]]
    wanted = set(preset["services"])
    to_enable = [u for u in loaded_units if u in wanted and not states[u]["enabled"]]
    to_disable = [u for u in loaded_units if u not in wanted and states[u]["enabled"]]
    to_start = [u for u in loaded_units if u in wanted and not states[u]["active"]]
    to_stop = [u for u in loaded_units if u not in wanted and states[u]["active"]]
    errors = []
    if to_disable:
        res = subprocess.run(["systemctl", "--user", "disable", *to_disable], capture_output=True, text=True, timeout=15)
        if res.returncode != 0 and res.stderr.strip():
            errors.append(res.stderr.strip())
    if to_enable:
        res = subprocess.run(["systemctl", "--user", "enable", *to_enable], capture_output=True, text=True, timeout=15)
        if res.returncode != 0 and res.stderr.strip():
            errors.append(res.stderr.strip())
    if to_stop:
        res = subprocess.run(["systemctl", "--user", "stop", "--no-block", *to_stop], capture_output=True, text=True, timeout=15)
        if res.returncode != 0 and res.stderr.strip():
            errors.append(res.stderr.strip())
    if to_start:
        subprocess.run(["systemctl", "--user", "reset-failed", *to_start], capture_output=True, text=True, timeout=10)
        res = subprocess.run(["systemctl", "--user", "start", "--no-block", *to_start], capture_output=True, text=True, timeout=15)
        if res.returncode != 0 and res.stderr.strip():
            errors.append(res.stderr.strip())
        time.sleep(0.35)
    presets, saved_active_id = save_config(presets, active_preset_id=preset_id)
    post_states = query_states()
    labels = {item["unit"]: item["label"] for item in MANAGED_SERVICES}
    for u in loaded_units:
        if u not in wanted:
            continue
        info = post_states.get(u, {})
        if info.get("conditionUnmet"):
            errors.append(f"{labels.get(u, u)}: не выполнено условие запуска")
        elif info.get("failed"):
            errors.append(f"{labels.get(u, u)}: ошибка запуска")
    msg = f"Режим «{preset['name']}» активирован и сохранён для автозапуска"
    return build_status(presets, saved_active_id, message=msg, error="; ".join(errors))


def toggle_service(unit, action):
    if unit not in MANAGED_UNIT_SET or action not in ("start", "stop"):
        return build_status(error="Некорректный сервис или действие")
    if action == "start":
        subprocess.run(["systemctl", "--user", "reset-failed", unit], capture_output=True, text=True, timeout=10)
    res = subprocess.run(["systemctl", "--user", action, "--no-block", unit], capture_output=True, text=True, timeout=15)
    err = res.stderr.strip() if res.returncode != 0 else ""
    label = next((s["label"] for s in MANAGED_SERVICES if s["unit"] == unit), unit)
    if action == "start" and not err:
        time.sleep(0.35)
        info = query_states().get(unit, {})
        if info.get("conditionUnmet"):
            err = f"{label}: не выполнено условие запуска"
        elif info.get("failed"):
            err = f"{label}: ошибка запуска"
    msg = f"{label}: {'запускается' if action == 'start' else 'останавливается'}"
    return build_status(message=msg, error=err)


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else "status"
    try:
        if cmd == "status":
            reply = build_status()
        elif cmd == "apply" and len(sys.argv) > 2:
            reply = apply_preset(sys.argv[2])
        elif cmd == "toggle-service" and len(sys.argv) > 3:
            reply = toggle_service(sys.argv[2], sys.argv[3])
        elif cmd == "save":
            raw = sys.argv[2] if len(sys.argv) > 2 else (sys.stdin.read() or "{}")
            incoming = json.loads(raw)
            presets, saved_active_id = save_config(incoming.get("presets", []))
            reply = build_status(presets, saved_active_id, message="Пресеты сохранены")
        else:
            reply = build_status(error="Неизвестная команда")
    except Exception as exc:
        reply = build_status(error=str(exc))
    print(json.dumps(reply, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
