#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tc="$(realpath "${1:-toolchain}")"
run="$(mktemp -d)"
trap 'rm -rf "$run"' EXIT
fx="$(find "$tc/dotnet/shared/Microsoft.NETCore.App" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)"
args=()
for lib in "$fx"/*.dll; do args+=("-r:$lib"); done
"$tc/dotnet/dotnet" "$tc/roslyn/tasks/netcore/bincore/csc.dll" -nologo -warnaserror+ -nostdlib+ -target:exe -out:"$run/test.dll" "${args[@]}" tests/policy-test.cs DesktopPolicy.cs
printf '{"runtimeOptions":{"tfm":"net8.0","framework":{"name":"Microsoft.NETCore.App","version":"%s"}}}\n' "${fx##*/}" > "$run/test.runtimeconfig.json"
"$tc/dotnet/dotnet" "$run/test.dll" "$run/backup"
