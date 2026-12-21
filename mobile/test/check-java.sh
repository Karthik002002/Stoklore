#!/bin/sh
# Desktop check of the background job's maths (Portfolio.java): javac + java from JDK 17, no Android.
set -eu
cd "$(dirname "$0")/.."
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"
out="$(mktemp -d)"
"$JAVA_HOME/bin/javac" -encoding UTF-8 -d "$out" src/com/stoklore/app/Portfolio.java src/com/stoklore/app/Seal.java src/com/stoklore/app/LockedPdf.java src/com/stoklore/app/Http.java src/com/stoklore/app/Laptop.java test/PortfolioCheck.java test/AlertSim.java
"$JAVA_HOME/bin/java" -Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -cp "$out" com.stoklore.app.PortfolioCheck
# dummy live prices through the alert engine, checked against an independent model (-v: every notification)
"$JAVA_HOME/bin/java" -Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -cp "$out" com.stoklore.app.AlertSim "$@"
rm -rf "$out"
