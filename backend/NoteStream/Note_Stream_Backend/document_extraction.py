"""Extract searchable text from uploaded documents."""

import subprocess

from pypdf import PdfReader

OFFICE_TYPES = {".doc", ".docx", ".rtf", ".odt", ".ppt", ".pptx", ".odp"}


class ConversionError(Exception):
    pass


def convert_file(command, message, timeout=120):
    try:
        subprocess.run(command, check=True, timeout=timeout, capture_output=True)
    except (subprocess.SubprocessError, FileNotFoundError) as exc:
        raise ConversionError(message) from exc


def document_sections(source, directory):
    original_suffix = source.suffix
    if source.suffix in OFFICE_TYPES:
        profile = directory / "office-profile"
        settings = profile / "user"
        settings.mkdir(parents=True)
        (settings / "registrymodifications.xcu").write_text(
            '<oor:items xmlns:oor="http://openoffice.org/2001/registry">'
            '<item oor:path="/org.openoffice.Office.Common/Security/Scripting">'
            '<prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop>'
            '</item></oor:items>', encoding="utf-8",
        )
        convert_file([
            "unshare", "--user", "--map-root-user", "--net", "--",
            "libreoffice", f"-env:UserInstallation={profile.as_uri()}",
            "--headless", "--convert-to", "pdf", "--outdir", str(directory), str(source),
        ], "The Office document could not be converted.")
        source = source.with_suffix(".pdf")
    try:
        if source.suffix == ".pdf":
            for number, page in enumerate(PdfReader(source).pages, 1):
                location = {"page": number} if original_suffix == ".pdf" else {}
                # Impress exports one page per slide with its default PDF export settings.
                if original_suffix in {".ppt", ".pptx", ".odp"}:
                    location = {"slide": number}
                yield page.extract_text() or "", location
        else:
            yield source.read_text(encoding="utf-8-sig"), {}
    except Exception as exc:
        raise ConversionError("The document could not be read. Check that it is valid and unlocked.") from exc
