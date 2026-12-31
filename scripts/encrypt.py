"""data/secret_raw.json을 암호화해 배포용 data/secret.enc.json을 만든다.

    python scripts/build.py
    python scripts/encrypt.py

비밀번호는 실행할 때 입력하며 어디에도 저장하지 않는다.
자동화할 때는 환경 변수 SECRET_PASSWORD로 전달할 수 있다.

방식: PBKDF2-HMAC-SHA256으로 키를 만들고 AES-256-GCM으로 암호화한다.
브라우저(app.js)는 같은 값을 Web Crypto API로 계산해 복호화한다.
"""

import base64
import getpass
import json
import os
import sys
import unicodedata
from pathlib import Path

try:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.hashes import SHA256
    from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
except ModuleNotFoundError:
    sys.exit("cryptography 모듈이 없습니다. 먼저 실행하세요: "
             "python -m pip install -r scripts/requirements.txt")

ROOT = Path(__file__).resolve().parent.parent
RAW_PATH = ROOT / "data" / "secret_raw.json"
ENCRYPTED_PATH = ROOT / "data" / "secret.enc.json"

ITERATIONS = 600_000
# 암호문은 누구나 내려받아 무제한으로 대입해 볼 수 있으므로 짧은 비밀번호를 막는다.
MIN_PASSWORD_LENGTH = 12
PADDING_BLOCK = 4096


def read_password():
    password = os.environ.get("SECRET_PASSWORD")
    if password is None:
        password = getpass.getpass("비밀번호 (화면에 표시되지 않습니다): ")
        if password != getpass.getpass("비밀번호 확인: "):
            sys.exit("두 비밀번호가 다릅니다. 파일을 쓰지 않았습니다.")
    # 한글 비밀번호가 운영체제마다 다른 바이트가 되지 않도록 NFC로 맞춘다. app.js도 같다.
    password = unicodedata.normalize("NFC", password)
    if len(password) < MIN_PASSWORD_LENGTH:
        sys.exit(f"비밀번호는 {MIN_PASSWORD_LENGTH}자 이상이어야 합니다. 파일을 쓰지 않았습니다.")
    return password


def encrypt(plaintext, password):
    # 파일 크기로 내용의 길이를 짐작하기 어렵게 공백을 채운다. JSON 해석에는 영향이 없다.
    plaintext += b" " * (-len(plaintext) % PADDING_BLOCK)
    salt, iv = os.urandom(16), os.urandom(12)
    key = PBKDF2HMAC(SHA256(), 32, salt, ITERATIONS).derive(password.encode("utf-8"))
    encode = lambda data: base64.b64encode(data).decode("ascii")
    return {
        "version": 1,
        "iterations": ITERATIONS,
        "salt": encode(salt),
        "iv": encode(iv),
        "ciphertext": encode(AESGCM(key).encrypt(iv, plaintext, None)),
    }


def main():
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")

    if not RAW_PATH.exists():
        sys.exit("data/secret_raw.json이 없습니다. 먼저 python scripts/build.py를 실행하세요.")
    data = json.loads(RAW_PATH.read_text(encoding="utf-8"))
    count = sum(len(docs) for docs in data["sections"].values())
    if not count:
        # content/secret/이 없는 PC에서 기존 암호문을 빈 내용으로 덮어쓰지 않는다.
        sys.exit("비공개 문서가 없어 중단했습니다. 기존 data/secret.enc.json은 그대로 두었습니다.")

    plaintext = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    payload = encrypt(plaintext, read_password())
    ENCRYPTED_PATH.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"data/secret.enc.json: 비공개 문서 {count}개를 암호화했습니다.")


if __name__ == "__main__":
    main()
