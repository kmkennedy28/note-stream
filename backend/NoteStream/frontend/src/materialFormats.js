const formats = {
    pdf: { pdf: "application/pdf" },
    word: {
        doc: "application/msword",
        docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        rtf: "application/rtf",
        odt: "application/vnd.oasis.opendocument.text",
    },
    powerpoint: {
        ppt: "application/vnd.ms-powerpoint",
        pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        odp: "application/vnd.oasis.opendocument.presentation",
    },
    spreadsheet: {
        xls: "application/vnd.ms-excel",
        xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        ods: "application/vnd.oasis.opendocument.spreadsheet",
    },
    text: {
        txt: "text/plain", md: "text/markdown", csv: "text/csv", tsv: "text/tab-separated-values",
        json: "application/json", xml: "application/xml", html: "text/html", htm: "text/html",
        log: "text/plain", yaml: "text/yaml", yml: "text/yaml",
    },
    image: {
        jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif",
        webp: "image/webp", bmp: "image/bmp", svg: "image/svg+xml", avif: "image/avif",
        tif: "image/tiff", tiff: "image/tiff", heic: "image/heic", heif: "image/heif",
    },
    audio: {
        mp3: "audio/mpeg", mpga: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4",
        aac: "audio/aac", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg",
        flac: "audio/flac", aiff: "audio/aiff", aif: "audio/aiff", wma: "audio/x-ms-wma",
    },
    video: {
        mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm",
        mpeg: "video/mpeg", mpg: "video/mpeg", avi: "video/x-msvideo",
        mkv: "video/x-matroska", wmv: "video/x-ms-wmv", ogv: "video/ogg",
    },
};

const byExtension = new Map(Object.entries(formats).flatMap(([kind, types]) =>
    Object.entries(types).map(([extension, mime]) => [extension, { kind, mime, extension }]),
));

export const acceptedFiles = [...byExtension.keys()].map(extension => `.${extension}`).join(",");
export const materialFormat = name => byExtension.get(/\.([^.]+)$/.exec(name.trim().toLowerCase())?.[1]);

export const canPreviewMaterial = material => ["ready", "processing"].includes(material.status);
