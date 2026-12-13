#!/usr/bin/env python3
"""Steam catalogue and a shell-owned Wallpaper Engine process. NDJSON over stdio."""
import fcntl
import json
import math
import os
from pathlib import Path
import re
import shutil
import selectors
import signal
import socket
import subprocess
import sys
import time


def steam_libraries():
    home = Path.home()
    roots = [home / suffix for suffix in (
        '.local/share/Steam', '.steam/steam',
        '.var/app/com.valvesoftware.Steam/.local/share/Steam',
        'snap/steam/common/.local/share/Steam')]
    for root in list(roots):
        try:
            vdf = (root / 'steamapps/libraryfolders.vdf').read_text()
            for path in re.findall(r'"path"\s*"((?:\\.|[^"\\])*)"', vdf):
                roots.append(Path(path.replace('\\\\', '\\').replace('\\"', '"')))
        except OSError:
            pass
    return list(dict.fromkeys(root.resolve() for root in roots if root.is_dir()))


def catalogue():
    items = []
    assets = ''
    seen = set()
    for library in steam_libraries():
        base = library / 'steamapps/common/wallpaper_engine/assets'
        if not assets and base.is_dir():
            assets = str(base)
        workshop = library / 'steamapps/workshop/content/431960'
        if not workshop.is_dir():
            continue
        for folder in workshop.iterdir():
            if not folder.is_dir() or folder.resolve() in seen:
                continue
            seen.add(folder.resolve())
            try:
                project = json.loads((folder / 'project.json').read_text())
                kind = str(project.get('type', '')).lower()
                if kind not in ('scene', 'video', 'web'):
                    continue
                preview = (folder / str(project.get('preview', 'preview.jpg'))).resolve()
                image = preview.as_uri() if preview.is_relative_to(folder.resolve()) and preview.is_file() else ''
                if kind == 'video':
                    video = (folder / str(project.get('file', ''))).resolve()
                    if video.is_relative_to(folder.resolve()) and video.is_file():
                        image = video.as_uri()
                items.append(dict(path=str(folder.resolve()), title=str(project.get('title') or folder.name),
                                  preview=image, kind=kind, id=folder.name))
            except (OSError, ValueError, TypeError, AttributeError):
                continue
    return sorted(items, key=lambda item: item['title'].casefold()), assets


def compositor(method='wallpaper.outputs', params=None):
    path = Path(os.environ['XDG_RUNTIME_DIR']) / ('shojiwm-' + os.environ['WAYLAND_DISPLAY'] + '.sock')
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as connection:
        connection.settimeout(2)
        connection.connect(str(path))
        connection.sendall((json.dumps(dict(id=1, method=method, params=params)) + '\n').encode())
        with connection.makefile('rb') as stream:
            for line in stream:
                reply = json.loads(line)
                if reply.get('id') == 1:
                    if 'error' in reply:
                        raise ValueError('Перезагрузи конфиг ShojiWM: Super+Shift+R')
                    return reply['result']
    raise OSError('ShojiWM не ответил')


def stop(process):
    if process is None:
        return
    # Only our own process group; never kill other Wallpaper Engine instances.
    try:
        os.killpg(process.pid, signal.SIGTERM)
    except ProcessLookupError:
        pass
    try:
        process.wait(timeout=3)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        process.wait()


def retire(process, retiring):
    # Reap old renderers without blocking wave updates on decoder shutdown.
    try:
        os.killpg(process.pid, signal.SIGTERM)
    except ProcessLookupError:
        pass
    retiring[process] = time.monotonic() + 3


def reap(retiring):
    for process, deadline in list(retiring.items()):
        if process.poll() is not None:
            del retiring[process]
        elif time.monotonic() >= deadline:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass


def ready_on_outputs(state, before, outputs):
    mapped = {layer['outputName'] for layer in state['layers']
              if layer['id'] not in before and layer['position']['width'] > 0
              and layer['position']['height'] > 0}
    return bool(outputs) and set(outputs).issubset(mapped)


def emit(event, **values):
    print(json.dumps(dict(event=event, **values), ensure_ascii=False), flush=True)


def crop_environment(selection):
    crop = selection.get('crop', dict(x=0.5, y=0, zoom=1))
    if not isinstance(crop, dict):
        raise ValueError('Некорректная область кадра')
    environment = os.environ.copy()
    for key, variable, low, high in (
        ('x', 'SHOJI_WALLPAPER_CROP_X', 0, 1),
        ('y', 'SHOJI_WALLPAPER_CROP_Y', 0, 1),
        ('zoom', 'SHOJI_WALLPAPER_ZOOM', 1, 3),
    ):
        value = crop.get(key)
        if type(value) not in (int, float) or not math.isfinite(value) or not low <= value <= high:
            raise ValueError('Некорректные настройки кадра')
        environment[variable] = str(value)
    return environment


def render_layers(selection, outputs, items, assets):
    if selection is None:
        return []
    if not isinstance(selection, dict):
        raise ValueError('Некорректный выбор обоев')
    layers = selection.get('layers', [dict(selection, outputs=outputs, visibleOutputs=outputs)])
    if not isinstance(layers, list) or len(layers) > len(outputs):
        raise ValueError('Некорректный набор экранов')
    result, occupied = [], set()
    for layer in layers:
        if not isinstance(layer, dict) or layer.get('mode') not in ('span', 'single'):
            raise ValueError('Неизвестный режим обоев')
        screens, visible = layer.get('outputs'), layer.get('visibleOutputs')
        if (not isinstance(screens, list) or not screens or not all(isinstance(s, str) for s in screens)
                or not set(screens).issubset(outputs) or len(set(screens)) != len(screens)
                or not isinstance(visible, list) or not visible or not all(isinstance(s, str) for s in visible)
                or not set(visible).issubset(screens) or occupied.intersection(visible)
                or (layer['mode'] == 'single' and len(screens) != 1)):
            raise ValueError('Некорректный набор экранов')
        occupied.update(visible)
        if layer.get('path') not in {item['path'] for item in items}:
            raise ValueError('Обои больше не найдены в библиотеке Steam')
        if not assets:
            raise ValueError('Не найдена папка assets установленного Wallpaper Engine')
        crop_environment(layer)
        result.append(layer)
    return result


def renderer_key(layer):
    # Visibility may shrink while an existing panoramic renderer keeps playing.
    return json.dumps({k: layer.get(k) for k in ('mode', 'outputs', 'path', 'crop')}, sort_keys=True)


MAX_LOG_BYTES = 2 * 1024 * 1024
TRIM_LOG_TAIL_BYTES = 64 * 1024
GAME_CHECK_INTERVAL = 2.0
RESUME_DELAY = 8.0
IGNORED_STEAM_APP_IDS = {'0', '431960'}
STEAM_HELPER_COMMS = {'steam', 'steamwebhelper', 'steam-runtime-l', 'srt-bwrap'}


def pause_flag(runtime=None):
    base = Path(runtime) if runtime is not None else Path(os.environ.get('XDG_RUNTIME_DIR') or f'/run/user/{os.getuid()}')
    return base / 'shoji-live-wallpaper.pause'


def steam_game_running():
    try:
        entries = os.listdir('/proc')
    except OSError:
        return False
    for entry in entries:
        if not entry.isdecimal():
            continue
        try:
            raw = Path(f'/proc/{entry}/cmdline').read_bytes()
        except OSError:
            continue
        if b'SteamLaunch' in raw and b'AppId=' in raw:
            args = [part.decode('utf-8', errors='replace') for part in raw.split(b'\0') if part]
            if 'SteamLaunch' in args:
                for arg in args:
                    if arg.startswith('AppId='):
                        app_id = arg.split('=', 1)[1]
                        if app_id.isdecimal() and app_id not in IGNORED_STEAM_APP_IDS:
                            return True
        try:
            comm = Path(f'/proc/{entry}/comm').read_text(errors='replace').strip()
            if comm in STEAM_HELPER_COMMS:
                continue
            env_raw = Path(f'/proc/{entry}/environ').read_bytes()
        except OSError:
            continue
        if b'SteamAppId=' not in env_raw and b'SteamGameId=' not in env_raw:
            continue
        for item in env_raw.split(b'\0'):
            if item.startswith((b'SteamAppId=', b'SteamGameId=')):
                app_id = item.split(b'=', 1)[1].decode('utf-8', errors='replace').strip()
                if app_id.isdecimal() and app_id not in IGNORED_STEAM_APP_IDS:
                    return True
    return False


def game_fps_session_running(runtime):
    root = runtime / 'shoji-shell' / 'game-fps'
    if not root.is_dir():
        return False
    for path in root.glob('game-*/session.json'):
        try:
            metadata = json.loads(path.read_text())
            pid = int(metadata['pid'])
            stat = Path(f'/proc/{pid}/stat').read_text()
            identity = stat[stat.rfind(')') + 2:].split()[19]
            if identity == str(metadata['identity']):
                return True
        except (OSError, ValueError, KeyError, TypeError, IndexError):
            continue
    return False


def still_frame(layer):
    folder = Path(layer.get('path', '')).resolve()
    if not folder.is_dir():
        return ''
    try:
        project = json.loads((folder / 'project.json').read_text())
    except (OSError, ValueError, TypeError):
        return ''
    kind = str(project.get('type', '')).lower()
    source = None
    if kind == 'video':
        candidate = (folder / str(project.get('file', ''))).resolve()
        if candidate.is_relative_to(folder) and candidate.is_file():
            source = candidate
    if source is None:
        candidate = (folder / str(project.get('preview', 'preview.jpg'))).resolve()
        if candidate.is_relative_to(folder) and candidate.is_file():
            source = candidate
    if source is None:
        return ''
    if source.suffix.lower() in ('.jpg', '.jpeg', '.png', '.webp'):
        return source.as_uri()
    cache_dir = Path(os.environ.get('XDG_CACHE_HOME') or Path.home() / '.cache') / 'shoji-shell' / 'live-pause'
    cache_dir.mkdir(parents=True, exist_ok=True)
    cached = cache_dir / f'{folder.name}.jpg'
    try:
        if cached.is_file() and cached.stat().st_mtime >= source.stat().st_mtime and cached.stat().st_size > 0:
            return cached.as_uri()
    except OSError:
        pass
    tmp = cache_dir / f'{folder.name}.tmp.jpg'
    try:
        result = subprocess.run(
            ['ffmpeg', '-y', '-v', 'error', '-i', str(source), '-frames:v', '1', '-q:v', '2', str(tmp)],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=15)
        if result.returncode == 0 and tmp.is_file() and tmp.stat().st_size > 0:
            tmp.replace(cached)
            return cached.as_uri()
    except (OSError, subprocess.SubprocessError):
        pass
    finally:
        tmp.unlink(missing_ok=True)
    return ''


def still_frames_for(layers):
    frames = {}
    for layer in layers.values():
        uri = still_frame(layer)
        if not uri:
            continue
        for output in layer.get('visibleOutputs') or layer.get('outputs') or []:
            frames[output] = uri
    return frames


def should_pause(runtime):
    return pause_flag(runtime).exists() or steam_game_running() or game_fps_session_running(runtime)


def trim_log(path):
    try:
        if path.stat().st_size <= MAX_LOG_BYTES:
            return
        with path.open('rb') as src:
            src.seek(-TRIM_LOG_TAIL_BYTES, os.SEEK_END)
            tail = src.read()
        newline = tail.find(b'\n')
        if newline != -1:
            tail = tail[newline + 1:]
        with path.open('wb') as dst:
            dst.write(tail)
    except OSError:
        pass


def launch(layer, assets, logs):
    screens = layer['outputs']
    environment = crop_environment(layer)
    libraries = Path(os.environ.get('XDG_DATA_HOME') or Path.home() / '.local/share') / 'shoji-shell/wallpaper-engine/lib'
    runtime = libraries.parent / 'runtime'
    private_engine = runtime / 'linux-wallpaperengine'
    executable = str(private_engine) if private_engine.is_file() else shutil.which('linux-wallpaperengine')
    if not executable:
        raise ValueError('Движок обоев не установлен. Выполни dotfiles/scripts/build-wallpaper-engine.sh и установи напечатанный bundle.')
    if private_engine.is_file() and not all(path.is_file() for path in
            (runtime / 'liblinux-wallpaperengine-lib.so', runtime / 'libcef.so', libraries / 'libmpv.so.2')):
        raise ValueError('Частный движок обоев установлен не полностью. Повтори установку bundle.')
    environment.update(SDL_AUDIODRIVER='dummy',
                       LD_LIBRARY_PATH=os.pathsep.join(filter(None, (
                           str(libraries), str(runtime), environment.get('LD_LIBRARY_PATH', '')))))
    command = [executable, '--layer', 'background', '--fps', '30',
               '--silent', '--noautomute', '--no-audio-processing', '--disable-mouse', '--assets-dir', assets]
    command += (['--screen-span', ','.join(screens)] if len(screens) > 1 else ['--screen-root', screens[0]])
    command += ['--bg', layer['path'], '--scaling', 'fill', '--clamp', 'border']
    log_path = logs / 'live-wallpaper.log'
    trim_log(log_path)
    with log_path.open('a') as log:
        if not private_engine.is_file():
            print('System engine fallback: private patches are not guaranteed.', file=log)
        print(time.strftime('\n%Y-%m-%d %H:%M:%S'), 'Starting:', ' '.join(command), file=log, flush=True)
        # A stuck decoder may ignore TERM; it must not outlive its supervisor.
        return subprocess.Popen(['setpriv', '--pdeathsig', 'KILL', '--', *command], stdin=subprocess.DEVNULL,
            stdout=log, stderr=log, start_new_session=True,
            env=environment, cwd=runtime if private_engine.is_file() else None)


def serve():
    runtime = Path(os.environ['XDG_RUNTIME_DIR'])
    lock = (runtime / 'shoji-live-wallpaper.lock').open('w')
    lock_deadline = time.monotonic() + 10
    while True:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            break
        except BlockingIOError:
            if time.monotonic() >= lock_deadline:
                raise RuntimeError('Управление обоями уже запущено другой оболочкой')
            # Quickshell creates the new generation before retiring the old one.
            time.sleep(0.1)
    logs = Path(os.environ.get('XDG_STATE_HOME') or Path.home() / '.local/state') / 'shoji-shell'
    logs.mkdir(parents=True, exist_ok=True)
    current, current_layers, candidates = {}, {}, {}
    retiring = {}
    pending = None
    paused_layers = {}
    game_paused = False
    last_game_check = 0.0
    resume_after = 0.0
    before = set()
    deadline = 0
    prepare_timeout = 45
    ready = False
    queue = []
    waiting = None
    items, assets = catalogue()
    emit('catalogue', items=items, assets=bool(assets), nativeWave=compositor().get('wallpaperWaveVersion', 0) >= 2)
    selector = selectors.DefaultSelector()
    selector.register(sys.stdin, selectors.EVENT_READ)
    # Read raw chunks: TextIO buffering can hide a second NDJSON command from select().
    buffer = b''
    def terminate(_signum, _frame):
        raise SystemExit(0)
    signal.signal(signal.SIGTERM, terminate)
    signal.signal(signal.SIGINT, terminate)
    try:
        while True:
            for _, _ in selector.select(0.1):
                chunk = os.read(sys.stdin.fileno(), 65536)
                if not chunk:
                    return
                buffer += chunk
                if len(buffer) > 1048576:
                    raise ValueError('Слишком большая команда')
                while b'\n' in buffer:
                    line, buffer = buffer.split(b'\n', 1)
                    try:
                        request = json.loads(line)
                        if not isinstance(request, dict):
                            raise ValueError('Ожидалась JSON-команда')
                        action = request.get('action')
                        if action == 'wave':
                            compositor('wallpaper.wave', request.get('state'))
                            if request.get('acknowledge'):
                                emit('frozen')
                        elif action == 'scan':
                            items, assets = catalogue()
                            emit('catalogue', items=items, assets=bool(assets), nativeWave=compositor().get('wallpaperWaveVersion', 0) >= 2)
                        elif action == 'prepare':
                            if pending is not None:
                                raise ValueError('Смена обоев уже выполняется')
                            selection = request.get('selection')
                            state = compositor()
                            outputs = [output['name'] for output in state['outputs']]
                            if not outputs:
                                raise ValueError('Нет подключённых мониторов')
                            before = {layer['id'] for layer in state['layers']}
                            layers = render_layers(selection, outputs, items, assets)
                            pending = {renderer_key(layer): layer for layer in layers}
                            resume_after = 0.0
                            if pending and should_pause(runtime):
                                queue = []
                                ready = True
                                emit('ready')
                            else:
                                paused_layers = {}
                                game_paused = False
                                queue = [key for key in pending if key not in current or current[key].poll() is not None]
                                if queue:
                                    waiting = queue.pop(0)
                                    candidates[waiting] = launch(pending[waiting], assets, logs)
                                prepare_timeout = 120 if request.get('restore') is True else 45
                                deadline = time.monotonic() + prepare_timeout
                                ready = not candidates
                                if ready:
                                    emit('ready')
                        elif action == 'commit':
                            if pending is None or not ready:
                                raise ValueError('Новые обои ещё не готовы')
                            if pending and should_pause(runtime):
                                for process in current.values():
                                    retire(process, retiring)
                                for process in candidates.values():
                                    retire(process, retiring)
                                current = {}
                                current_layers = {}
                                candidates = {}
                                paused_layers = dict(pending)
                                pending = None
                                ready = False
                                game_paused = True
                                resume_after = 0.0
                                emit('committed', active=False)
                                emit('paused', active=False, frames=still_frames_for(paused_layers))
                            else:
                                for key in list(current):
                                    if key not in pending:
                                        retire(current.pop(key), retiring)
                                        current_layers.pop(key, None)
                                current.update(candidates)
                                current_layers.update(pending)
                                candidates = {}
                                pending = None
                                ready = False
                                paused_layers = {}
                                game_paused = False
                                resume_after = 0.0
                                emit('committed', active=bool(current))
                        elif action == 'cancel':
                            for process in candidates.values(): retire(process, retiring)
                            candidates = {}
                            pending = None
                            ready = False
                            emit('cancelled', active=bool(current))
                        else:
                            raise ValueError('Неизвестная команда')
                    except (OSError, ValueError, TypeError, KeyError) as error:
                        for process in candidates.values(): retire(process, retiring)
                        candidates = {}
                        pending = None
                        ready = False
                        emit('error', message=str(error), active=bool(current))
            if candidates:
                failure = ''
                if any(process.poll() is not None for process in candidates.values()):
                    failure = 'Движок не смог открыть сцену. Лог: ~/.local/state/shoji-shell/live-wallpaper.log'
                elif not ready:
                    try:
                        state = compositor()
                        outputs = pending[waiting]['outputs']
                        if ready_on_outputs(state, before, outputs):
                            # Shoji layer geometry comes from RendererSurfaceState.view():
                            # nonzero dimensions mean a buffer was committed, not merely configured.
                            # Map retained panoramas before individual replacements;
                            # asynchronous decoder startup must not reverse their stack.
                            if queue:
                                before = {layer['id'] for layer in state['layers']}
                                waiting = queue.pop(0)
                                candidates[waiting] = launch(pending[waiting], assets, logs)
                                deadline = time.monotonic() + prepare_timeout
                            else:
                                ready = True
                                emit('ready')
                    except (OSError, ValueError, KeyError):
                        pass
                    if not ready and time.monotonic() >= deadline:
                        failure = f'Обои не подготовили кадр на всех мониторах за {prepare_timeout} секунд'
                if failure:
                    for process in candidates.values(): retire(process, retiring)
                    candidates = {}
                    pending = None
                    ready = False
                    emit('error', message=failure, active=bool(current))
            if any(process.poll() is not None for process in current.values()):
                for process in current.values(): retire(process, retiring)
                current = {}
                current_layers = {}
                emit('stopped', message='Движок завершился. Серый фон до восстановления видеообоев.')
            now = time.monotonic()
            if pending is None and not candidates and now - last_game_check >= GAME_CHECK_INTERVAL:
                last_game_check = now
                if should_pause(runtime):
                    resume_after = 0.0
                    if not game_paused and current:
                        paused_layers = dict(current_layers)
                        frames = still_frames_for(paused_layers)
                        emit('paused', active=False, frames=frames)
                        for process in current.values():
                            retire(process, retiring)
                        current = {}
                        current_layers = {}
                        game_paused = True
                elif game_paused:
                    if resume_after == 0.0:
                        resume_after = now + RESUME_DELAY
                    elif now >= resume_after:
                        resume_after = 0.0
                        for key, layer in paused_layers.items():
                            current[key] = launch(layer, assets, logs)
                            current_layers[key] = layer
                        paused_layers = {}
                        game_paused = False
                        emit('resumed', active=bool(current), frames={})
            reap(retiring)
    finally:
        for process in [*candidates.values(), *current.values(), *retiring]: stop(process)
        try:
            compositor('wallpaper.wave', dict(active=False))
        except (OSError, ValueError):
            pass
        selector.close()
        lock.close()


if __name__ == '__main__':
    if sys.argv[1:] == ['--pause']:
        pause_flag().write_text('manual\n')
        sys.exit(0)
    if sys.argv[1:] == ['--resume']:
        pause_flag().unlink(missing_ok=True)
        sys.exit(0)
    if sys.argv[1:] == ['--toggle']:
        flag = pause_flag()
        if flag.exists():
            flag.unlink(missing_ok=True)
        else:
            flag.write_text('manual\n')
        sys.exit(0)
    try:
        serve()
    except (OSError, ValueError, RuntimeError, KeyError) as error:
        emit('error', message=str(error), active=False)
        sys.exit(1)
