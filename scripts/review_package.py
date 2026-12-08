"""Package tracked product sources for independent audit; no credentials/user data."""
from pathlib import Path
import zipfile
root=Path(__file__).resolve().parents[1]
allowed_dirs={'dist','tests','scripts','android'}
allowed_files={'README.md','CLAUDE_REVIEW.md','COMPARISON.md','package.json'}
out=root/'dist/smena-source.zip'
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
 for p in sorted(root.rglob('*')):
  rel=p.relative_to(root)
  if not p.is_file() or p.suffix in {'.zip','.gz','.tar'} or any(x.startswith('.') for x in rel.parts) or any(x in {'node_modules','build','__pycache__'} for x in rel.parts):continue
  if rel.parts[0] in allowed_dirs or str(rel) in allowed_files:z.write(p,rel)
print(f'Review package: {out.name}, {out.stat().st_size} bytes')
