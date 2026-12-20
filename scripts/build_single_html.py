"""Portable offline simulator. Open in a recent browser; WebCrypto required."""
from pathlib import Path
from base64 import b64encode
import subprocess,sys
root=Path(__file__).resolve().parents[1]
subprocess.run([sys.executable,str(root/"scripts"/"build_preview.py")],check=True)
out=root/"preview"/"dist"
html=(out/"index.html").read_text()
icon="data:image/svg+xml;base64,"+b64encode((out/"icon.svg").read_bytes()).decode()
html=html.replace("./icon.svg",icon)
html=html.replace('<link rel="stylesheet" href="./style.css">','<style>\n'+(out/"style.css").read_text()+'\n</style>')
def wrapped(path,export):
    s=path.read_text().replace("export async function ","async function ")
    return f"const {export}=(()=>{{\n{s}\nreturn {export};\n}})();"
app=(out/"app.js").read_text()
app=app.replace('import {demoApi} from "./demo-api.js";\n','').replace('import {verifyDisclosure} from "./proof.js";\n','')
bundle=wrapped(out/"demo-api.js","demoApi")+"\n"+wrapped(out/"proof.js","verifyDisclosure")+"\n"+app
assert '</script' not in bundle.lower()
html=html.replace('<script type="module" src="./app.js"></script>','<script type="module">\n'+bundle+'\n</script>')
target=Path(sys.argv[1]) if len(sys.argv)>1 else root/"preview"/"SilentAid_Demo.html"
target.write_text(html);print(target)
