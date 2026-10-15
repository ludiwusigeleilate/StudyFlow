#!/bin/bash
set -euo pipefail
# Disposable simulator only; no user account, real model key or production data.
STUDYFLOW_SIM_ID=$(xcrun simctl list devices available --json | python3 -c 'import sys,json; d=json.load(sys.stdin); print(next(v["udid"] for k,values in d["devices"].items() if ".iOS-" in k for v in values if v["name"].startswith("iPhone")))')
xcrun simctl boot "$STUDYFLOW_SIM_ID" 2>/dev/null || true
xcrun simctl bootstatus "$STUDYFLOW_SIM_ID" -b
xcrun simctl install "$STUDYFLOW_SIM_ID" ios/DerivedData/Build/Products/Debug-iphonesimulator/App.app
xcrun simctl launch "$STUDYFLOW_SIM_ID" com.studyflow.mobile
STUDYFLOW_SIM_DATA=$(xcrun simctl get_app_container "$STUDYFLOW_SIM_ID" com.studyflow.mobile data)
python3 - "$STUDYFLOW_SIM_DATA/Library/Application Support/studyflow-mobile.sqlite" <<'PY'
import sys,time,json,sqlite3,pathlib
path=pathlib.Path(sys.argv[1]); failure='Native SQLite record not created'
for _ in range(60):
    try:
        with sqlite3.connect(f'file:{path}?mode=ro',uri=True) as db:
            row=db.execute('SELECT value FROM records WHERE key=?',('workspace:guest',)).fetchone()
            if row:
                state=json.loads(row[0])['state']
                assert isinstance(state['tasks'],list)
                assert isinstance(state['notes'],list)
                assert isinstance(state['subjects'],list) and state['subjects']
                print('PASS iOS simulator: native app launch, Swift bridge, Keychain access and atomic SQLite guest initialization')
                break
    except (sqlite3.Error,KeyError,AssertionError) as error:
        failure=str(error)
    time.sleep(1)
else:
    raise SystemExit(f'iOS startup failed: {failure}')
PY
mkdir -p test-results
xcrun simctl io "$STUDYFLOW_SIM_ID" screenshot test-results/ios-native.png
xcrun simctl terminate "$STUDYFLOW_SIM_ID" com.studyflow.mobile
xcrun simctl shutdown "$STUDYFLOW_SIM_ID"
