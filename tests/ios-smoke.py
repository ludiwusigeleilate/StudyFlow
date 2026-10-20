#!/usr/bin/env python3
"""Launch a disposable iPhone simulator; never use production credentials."""
import json
import os
import pathlib
import re
import sqlite3
import subprocess
import sys
import time

def run(*args, timeout=120, capture=False):
    print("+", " ".join(map(str, args)), flush=True)
    result = subprocess.run(list(map(str, args)), text=True, check=True,
                            stdout=subprocess.PIPE if capture else None, timeout=timeout)
    return result.stdout.strip() if capture else ""

device = None
try:
    listing = json.loads(run("xcrun", "simctl", "list", "devices", "available", "--json", capture=True))
    runtimes = [(tuple(map(int, re.findall(r"\d+", key))), key, phones)
                for key, devices in listing["devices"].items() if ".iOS-" in key
                if (phones := [phone for phone in devices if phone["name"].startswith("iPhone")])]
    requested_runtime = os.environ.get("IOS_SMOKE_RUNTIME")
    if requested_runtime:
        runtimes = [item for item in runtimes if item[1] == requested_runtime]
    if not runtimes:
        raise RuntimeError(f"No available iPhone for requested runtime: {requested_runtime}")
    _, runtime, phones = max(runtimes, key=lambda item: item[0])
    phone_type = phones[0].get("deviceTypeIdentifier") or phones[0]["name"]
    # A fresh device avoids migration of the runner image's pre-existing devices.
    device = run("xcrun", "simctl", "create", "StudyFlow Smoke", phone_type, runtime, capture=True)
    print("Selected runtime:", runtime, "device:", device, flush=True)
    run("xcrun", "simctl", "boot", device)
    run("xcrun", "simctl", "bootstatus", device, "-b", timeout=600)
    run("xcrun", "simctl", "install", device,
        "ios/DerivedData/Build/Products/Debug-iphonesimulator/App.app")
    run("xcrun", "simctl", "launch", device, "com.studyflow.mobile")
    container = run("xcrun", "simctl", "get_app_container", device,
                    "com.studyflow.mobile", "data", capture=True)
    database = pathlib.Path(container) / "Library/Application Support/studyflow-mobile.sqlite"
    failure = "Native SQLite record not created"
    for _ in range(60):
        try:
            with sqlite3.connect(f"file:{database}?mode=ro", uri=True) as connection:
                row = connection.execute("SELECT value FROM records WHERE key=?", ("workspace:guest",)).fetchone()
                if row:
                    state = json.loads(row[0])["state"]
                    assert isinstance(state["tasks"], list)
                    assert isinstance(state["notes"], list)
                    assert isinstance(state["subjects"], list) and state["subjects"]
                    print("PASS iOS: app launch, native bridge, credential lookup and SQLite guest initialization", flush=True)
                    break
        except (sqlite3.Error, KeyError, AssertionError) as error:
            failure = str(error)
        time.sleep(1)
    else:
        raise RuntimeError(f"iOS startup failed: {failure}; database exists: {database.exists()}")
finally:
    if device:
        pathlib.Path("test-results").mkdir(exist_ok=True)
        if sys.exc_info()[0] is not None:
            # Only our fixed diagnostic messages; no bridge payloads or credentials.
            try:
                log = run("xcrun", "simctl", "spawn", device, "log", "show",
                          "--last", "5m", "--style", "compact", "--predicate",
                          'process == "App" AND eventMessage BEGINSWITH "StudyFlow"',
                          timeout=30, capture=True)
                pathlib.Path("test-results/ios-native.log").write_text(log, encoding="utf-8")
                print(log, flush=True)
            except (subprocess.SubprocessError, OSError) as error:
                print("Simulator diagnostics:", str(error), flush=True)
        for command in [
            ["xcrun", "simctl", "io", device, "screenshot", "test-results/ios-native.png"],
            ["xcrun", "simctl", "shutdown", device],
            ["xcrun", "simctl", "delete", device],
        ]:
            try:
                run(*command, timeout=30)
            except (subprocess.SubprocessError, OSError) as error:
                print("Simulator cleanup:", str(error), flush=True)
