import json
import os
import subprocess
import sys
import tempfile

from faster_whisper import WhisperModel

MODEL_NAME = os.environ.get("WHISPER_MODEL", "small")
CACHE_DIR = os.environ.get("WHISPER_CACHE_DIR", "/opt/whisper-cache")
CPU_THREADS = int(os.environ.get("WHISPER_THREADS", str(min(8, os.cpu_count() or 4))))

_model = None


def get_model():
    global _model
    if _model is None:
        os.makedirs(CACHE_DIR, exist_ok=True)
        _model = WhisperModel(
            MODEL_NAME,
            device="cpu",
            compute_type="int8",
            cpu_threads=CPU_THREADS,
            download_root=CACHE_DIR,
        )
    return _model


def to_wav(input_path: str) -> str:
    fd, wav_path = tempfile.mkstemp(suffix=".wav", prefix="fc-wav-")
    os.close(fd)
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            input_path,
            "-ar",
            "16000",
            "-ac",
            "1",
            "-c:a",
            "pcm_s16le",
            wav_path,
        ],
        check=True,
    )
    return wav_path


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "--preload":
        get_model()
        print("WHISPER_MODEL_READY", flush=True)
        return

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req_id = None
        wav_path = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            audio_path = req["path"]
            prompt = req.get("prompt", "")
            wav_path = to_wav(audio_path)
            model = get_model()

            # Disable aggressive VAD so short 1-2s WhatsApp voice notes are never trimmed away
            segments, info = model.transcribe(
                wav_path,
                beam_size=4,
                temperature=0.0,
                vad_filter=False,
                condition_on_previous_text=False,
                initial_prompt=prompt or None,
            )
            text = " ".join(seg.text.strip() for seg in segments if seg.text.strip()).strip()
            resp = {
                "id": req_id,
                "ok": True,
                "transcript": text,
                "language": getattr(info, "language", None),
            }
        except Exception as exc:
            resp = {"id": req_id, "ok": False, "error": str(exc)}
        finally:
            if wav_path and os.path.exists(wav_path):
                try:
                    os.remove(wav_path)
                except OSError:
                    pass
        sys.stdout.write(json.dumps(resp, ensure_ascii=False) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
