# A .wgt is an unsigned zip; whoever installs it signs it (Apps2Samsung does).
import os
import re
import xml.etree.ElementTree as ET
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, 'apps', 'tv')
DIST = os.path.join(APP, 'dist')
OUT_DIR = os.path.join(ROOT, 'dist')
ASSETS = ['config.xml', 'icon.png', 'brand.png']
OUTPUT = 'VexonTV.wgt'


def main():
    if not os.path.isfile(os.path.join(DIST, 'index.html')):
        raise SystemExit('missing apps/tv/dist/index.html; run `pnpm build:tv` first')

    entries = []
    for folder in ASSETS:
        path = os.path.join(APP, folder)
        if not os.path.isfile(path):
            raise SystemExit('missing apps/tv/' + folder)
        entries.append((path, folder))

    config_path = os.path.join(APP, 'config.xml')
    try:
        widget = ET.parse(config_path).getroot()
    except ET.ParseError as error:
        raise SystemExit('invalid apps/tv/config.xml: %s' % error)
    version = widget.get('version')
    if not version or not re.fullmatch(r'\d+\.\d+\.\d+', version):
        raise SystemExit(
            'apps/tv/config.xml <widget> version must be x.y.z (got %r)' % (version,)
        )

    for dirpath, dirs, names in os.walk(DIST):
        dirs.sort()
        names.sort()
        for name in names:
            if name.startswith('.') or name == OUTPUT:
                continue
            path = os.path.join(dirpath, name)
            arcname = os.path.relpath(path, DIST)
            entries.append((path, arcname.replace(os.sep, '/')))

    out = os.path.join(OUT_DIR, OUTPUT)
    os.makedirs(OUT_DIR, exist_ok=True)
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as archive:
        for path, arcname in entries:
            archive.write(path, arcname)
    print(
        '%s  v%s  %.2f MB  (%d files)'
        % (out, version, os.path.getsize(out) / 1048576, len(entries))
    )


if __name__ == '__main__':
    main()
