"""Create static browser simulation, separate from Node/SQLite backend."""
from pathlib import Path
import shutil
root=Path(__file__).resolve().parents[1]
out=root/"preview"/"dist";out.mkdir(exist_ok=True)
for p in (root/"public").iterdir():
    if p.is_file(): shutil.copyfile(p,out/p.name)
shutil.copyfile(root/"preview"/"demo-api.js",out/"demo-api.js")
p=out/"app.js";s=p.read_text()
s='import {demoApi} from "./demo-api.js";\n'+s
start=s.index("async function api(path,body,role){")
end=s.index("\nfunction toast(",start)
s=s[:start]+"async function api(path,body,role){return demoApi(path,body,role);}\n"+s[end:]
s=s.replace("All funds and transaction evidence on this screen are fictional. No blockchain transaction is broadcast.","Browser-only walkthrough. State resets on reload; no SQLite server, wallet or blockchain connection.")
s=s.replace("Atomic grant claim","Serialized browser claim")
p.write_text(s)
p=out/"index.html";s=p.read_text().replace('href="/','href="./').replace('src="/','src="./').replace('SilentAid — Private student support','SilentAid — Browser proof studio');p.write_text(s)
print("Browser simulation:",out)
