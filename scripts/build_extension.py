#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把 extension.src.js + cli/builder.py + 模板 打包成 .vsix

    python scripts/build_extension.py
产物: dist/mc102-tools-<version>.vsix
"""
import json
import os
import re
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXT = os.path.join(ROOT, "extension")
DIST = os.path.join(ROOT, "dist")

CONTENT_TYPES = """<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension=".json" ContentType="application/json"/>
<Default Extension=".js" ContentType="application/javascript"/>
<Default Extension=".vsixmanifest" ContentType="text/xml"/>
<Default Extension=".md" ContentType="text/markdown"/>
<Default Extension=".png" ContentType="image/png"/>
</Types>"""

MANIFEST = """<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
<Metadata>
<Identity Language="en-US" Id="{name}" Version="{version}" Publisher="{publisher}"/>
<DisplayName>{displayName}</DisplayName>
<Description xml:space="preserve">{description}</Description>
<Tags>mc102,whalesbot,embedded,arm</Tags>
<Categories>Other</Categories>
<GalleryFlags>Public</GalleryFlags>
<Properties>
<Property Id="Microsoft.VisualStudio.Code.Engine" Value="{engine}"/>
<Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace"/>
<Property Id="Microsoft.VisualStudio.Code.ExecutesCode" Value="true"/>
</Properties>
</Metadata>
<Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
<Dependencies/>
<Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/></Assets>
</PackageManifest>"""


def build_js():
    src = open(os.path.join(EXT, "extension.src.js"), encoding="utf-8").read()
    builder = open(os.path.join(ROOT, "cli", "builder.py"), encoding="utf-8").read()
    tpl = open(os.path.join(EXT, "templates", "user_main.c"), encoding="utf-8").read()

    for token in ("__BUILDER_PY__", "__TEMPLATE_C__"):
        if token not in src:
            sys.exit("extension.src.js 缺少占位符 %s" % token)

    src = src.replace("__BUILDER_PY__", json.dumps(builder, ensure_ascii=False))
    src = src.replace("__TEMPLATE_C__", json.dumps(tpl, ensure_ascii=False))
    return src


def main():
    pkg = json.load(open(os.path.join(EXT, "package.json"), encoding="utf-8"))
    version = pkg["version"]
    js = build_js()

    os.makedirs(DIST, exist_ok=True)
    js_path = os.path.join(DIST, "extension.js")
    with open(js_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(js)

    out = os.path.join(DIST, "%s-%s.vsix" % (pkg["name"], version))
    manifest = MANIFEST.format(
        name=pkg["name"], version=version, publisher=pkg["publisher"],
        displayName=pkg["displayName"], description=pkg["description"],
        engine=pkg["engines"]["vscode"])

    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", CONTENT_TYPES)
        z.writestr("extension.vsixmanifest", manifest)
        z.write(os.path.join(EXT, "package.json"), "extension/package.json")
        z.write(js_path, "extension/extension.js")

    print("%s  (%.1f KB)" % (out, os.path.getsize(out) / 1024.0))


if __name__ == "__main__":
    main()
