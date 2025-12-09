import re, pathlib

src = pathlib.Path("asset_db.sql")
dst = pathlib.Path("rxasset_unmodified_rest.sql")

# tables now owned by Alembic (exclude old names too)
EXCLUDE = {
    "clients","users","roles","user_roles",
    "sessions","user_sessions",
    "email_otp","email_otps",
    "password_reset","password_history"
}

start = re.compile(r"^\s*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?(\w+)\b", re.I)
ref   = re.compile(r"(?:public\.)?(\w+)\b", re.I)

out, skipping = [], False
for line in src.read_text(encoding="utf-8", errors="ignore").splitlines(True):
    if not skipping:
        m = start.match(line)
        if m and m.group(1).lower() in EXCLUDE:
            skipping = True
            continue
        # drop statements (indexes/triggers/constraints) that reference excluded tables
        if EXCLUDE & {x.lower() for x in ref.findall(line)}:
            continue
        out.append(line)
    else:
        if ";" in line:
            skipping = False
        continue

dst.write_text("".join(out), encoding="utf-8")
print("Wrote", dst.resolve())
