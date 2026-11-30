#!/usr/bin/env python3
"""Delivery guard for the dual-forum APK.

A previous build shipped the stock nsh runtime dex and silently lost the
"select any character in a post body and copy it" fix. This check makes that
regression impossible to miss: run it on the signed APK before presenting it.
"""
import hashlib
import sys
import zipfile

SELECT_DEX_MD5 = "c03c56620012bfd52dc45aef77c763f7"  # patches/nsh-0.7.2-select/classes.dex
REQUIRED = [
    "res/xml/network_security_config.xml",
    "res/raw/sectigo_e46.pem",
    "res/raw/sectigo_e46_usertrust.pem",
    "assets/nsh/app.json",
]


def main() -> int:
    if len(sys.argv) != 2:
        print("usage: verify_apk_guard.py <signed.apk>")
        return 2
    path = sys.argv[1]
    with zipfile.ZipFile(path) as apk:
        names = set(apk.namelist())
        problems = []
        missing = [name for name in REQUIRED if name not in names]
        if missing:
            problems.append("missing entries: " + ", ".join(missing))
        dex = hashlib.md5(apk.read("classes.dex")).hexdigest() if "classes.dex" in names else None
        if dex != SELECT_DEX_MD5:
            problems.append(
                "classes.dex is %s, expected %s (select-any-character patch lost)"
                % (dex, SELECT_DEX_MD5)
            )
        manifest = apk.read("AndroidManifest.xml") if "AndroidManifest.xml" in names else b""
        # apktool compiles the manifest to binary, where attribute names are UTF-16.
        if (b"networkSecurityConfig" not in manifest
                and "networkSecurityConfig".encode("utf-16le") not in manifest):
            problems.append("manifest has no networkSecurityConfig")
    if problems:
        for problem in problems:
            print("FAIL:", problem)
        return 1
    print("OK: select-text dex, TLS config and JS bundle are all present")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
