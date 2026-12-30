# A .wgt is an unsigned zip; whoever installs it signs it (Apps2Samsung does).
import os
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, 'dist')
ASSETS = ['config.xml', 'icon.png', 'brand.png']
OUTPUT = 'VexonTV.wgt'


def main():
    if not os.path.isfile(os.path.join(DIST, 'index.html')):
        raise SystemExit('missing dist/index.html; run `pnpm build` first')

    entries = []
    for folder in ASSETS:
        if not os.path.isfile(os.path.join(ROOT, folder)):
            raise SystemExit('missing ' + folder)
        entries.append((os.path.join(ROOT, folder), folder))

    for dirpath, _, names in os.walk(DIST):
        for name in sorted(names):
            if name.startswith('.') or name == OUTPUT:
                continue
            path = os.path.join(dirpath, name)
            arcname = os.path.relpath(path, DIST)
            entries.append((path, arcname.replace(os.sep, '/')))

    out = os.path.join(DIST, OUTPUT)
    os.makedirs(DIST, exist_ok=True)
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as archive:
        for path, arcname in entries:
            archive.write(path, arcname)
    print('%s  %.2f MB  (%d files)' % (out, os.path.getsize(out) / 1048576, len(entries)))


if __name__ == '__main__':
    main()
