import { useRef, useState } from "react";
import { result, supabase } from "../supabase.js";
import "./UploadMaterials.css";
import { isMediaKind, MEDIA_MAX_BYTES, transcribeMedia } from "../transcription.js";

import { acceptedFiles, materialFormat } from "../materialFormats.js";

const MAX_FILE_SIZE = 50 * 1024 * 1024;

function folderLabel(folder, folders) {
    const byId = new Map(folders.map(item => [item.id, item]));
    const parts = [folder.name];
    let parentId = folder.parent_id;
    while (parentId && byId.has(parentId)) {
        const parent = byId.get(parentId);
        parts.unshift(parent.name);
        parentId = parent.parent_id;
    }
    return parts.join(" / ");
}

export default function UploadMaterials({
    workspace,
    folders,
    selectedFolder,
    onSelectFolder,
    onUploadComplete,
    disabled,
}) {
    const [files, setFiles] = useState([]);
    const [isDragging, setIsDragging] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [uploadStage, setUploadStage] = useState(0);
    const [uploadError, setUploadError] = useState("");
    const [uploadMessage, setUploadMessage] = useState("");
    const fileInputRef = useRef(null);
    const destinationId = folders.some(folder => folder.id === selectedFolder)
        ? selectedFolder
        : folders.find(folder => folder.is_default)?.id ?? "";

    const addFiles = (selectedFiles) => {
        setFiles((currentFiles) => [...currentFiles, ...Array.from(selectedFiles)]);
        setUploadError("");
        setUploadMessage("");
    };

    const handleFileSelection = (event) => {
        addFiles(event.target.files);
        event.target.value = "";
    };

    const handleDrop = (event) => {
        event.preventDefault();
        setIsDragging(false);
        addFiles(event.dataTransfer.files);
    };

    const removeFile = (fileIndex) => {
        setFiles((currentFiles) => currentFiles.filter((_, index) => index !== fileIndex));
    };

    const uploadFiles = async (event) => {
        event.preventDefault();
        if (uploading || disabled || !destinationId || files.length === 0) return;
        setUploading(true);
        setUploadError("");
        setUploadMessage("");
        const completed = [];
        const failures = [];

        for (const [index, file] of files.entries()) {
            setUploadStage(index + 1);
            const format = materialFormat(file.name);
            const kind = format?.kind;
            if (!kind || file.size < 1 || file.size > (isMediaKind(kind) ? MEDIA_MAX_BYTES : MAX_FILE_SIZE)) {
                failures.push(`${file.name}: unsupported format or file size (25 MB for media, 50 MiB for other files).`);
                continue;
            }

            let reservation;
            try {
                const reservations = await result(supabase.rpc("reserve_material_upload", {
                    p_folder_id: destinationId,
                    p_name: file.name,
                    p_kind: kind,
                    p_mime_type: format.mime,
                    p_byte_size: file.size,
                }));
                reservation = reservations?.[0];
                if (!reservation?.material_id || !reservation.storage_path) {
                    throw new Error("The database did not return an upload reservation.");
                }
                const { error } = await supabase.storage
                    .from("note-stream-materials")
                    .upload(reservation.storage_path, file, {
                        contentType: kind === "text" || format.extension === "svg" ? "application/octet-stream" : format.mime,
                        upsert: false,
                    });
                if (error) throw error;
            } catch (error) {
                if (reservation?.material_id) {
                    try {
                        await result(supabase.rpc("fail_material_upload", {
                            p_material_id: reservation.material_id,
                        }));
                    } catch (failureError) {
                        failures.push(`${file.name}: ${error.message}. Could not update its upload status: ${failureError.message}`);
                        continue;
                    }
                }
                failures.push(`${file.name}: ${error.message}`);
                continue;
            }

            try {
                await result(supabase.rpc("complete_material_upload", {
                    p_material_id: reservation.material_id,
                }));
                completed.push(file);
                if (isMediaKind(kind)) {
                    // The material card can recover a queued job if this request is interrupted.
                    void transcribeMedia(reservation.material_id).catch(() => {});
                }
            } catch (error) {
                failures.push(`${file.name}: uploaded to storage, but could not finalize its workspace record: ${error.message}`);
            }
        }

        setFiles(current => current.filter(file => !completed.includes(file)));
        setUploadMessage(completed.length
            ? `${completed.length} file${completed.length === 1 ? "" : "s"} uploaded to ${folderLabel(folders.find(folder => folder.id === destinationId), folders)}.`
            : "");
        setUploadError(failures.join(" "));
        setUploading(false);
        if (completed.length) {
            try {
                await onUploadComplete(destinationId, completed.length === files.length && failures.length === 0);
            } catch (error) {
                setUploadError(current => [current, `Uploads completed, but the workspace could not refresh: ${error.message}`].filter(Boolean).join(" "));
            }
        }
    };

    const formatFileSize = (size) => {
        if (size < 1024) return `${size} B`;
        if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
        return `${(size / (1024 * 1024)).toFixed(1)} MB`;
    };

    return (
        <div className="upload-page">
            <div className="upload-layout">
                <section className="upload-section" aria-labelledby="upload-title">
                    <h1 id="upload-title">Upload files</h1>

                    <p className="upload-description">
                        Choose files and save them in a folder in {workspace?.name ?? "your workspace"}.
                    </p>

                    <input
                        ref={fileInputRef}
                        className="upload-file-input"
                        type="file"
                        multiple
                        accept={acceptedFiles}
                        onChange={handleFileSelection}
                        aria-label="Select files to upload"
                        disabled={disabled || uploading}
                    />
                    <button
                        className={`upload-dropzone${isDragging ? " is-dragging" : ""}`}
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        onDragEnter={(event) => {
                            event.preventDefault();
                            setIsDragging(true);
                        }}
                        onDragOver={(event) => event.preventDefault()}
                        onDragLeave={(event) => {
                            event.preventDefault();
                            setIsDragging(false);
                        }}
                        onDrop={handleDrop}
                        aria-describedby="upload-hint"
                    >
                        <svg
                            className="upload-cloud-icon"
                            viewBox="0 0 48 48"
                            aria-hidden="true"
                        >
                            <path d="M14 35h-2a9 9 0 0 1-1-18 14 14 0 0 1 27-1 10 10 0 0 1-1 19h-3" />
                            <path d="M24 39V20m0 0-7 7m7-7 7 7" />
                        </svg>
                        <span className="upload-dropzone-title">Drag files here</span>
                        <span className="upload-dropzone-divider">or</span>
                        <span className="upload-browse-label">Browse files</span>
                        <span id="upload-hint" className="upload-hint">
                            PDFs, Office documents, spreadsheets, slides, text, and images up to 50 MiB.
                            Audio and video up to 25 MB are sent to AssemblyAI for transcription.
                        </span>
                    </button>

                    {files.length > 0 && (
                        <ul className="selected-files" aria-label="Selected files">
                            {files.map((file, index) => (
                                <li
                                    className="selected-file"
                                    key={`${file.name}-${file.lastModified}-${index}`}
                                >
                                    <span className="selected-file-icon" aria-hidden="true">
                                        {file.name.split(".").pop()?.slice(0, 4).toUpperCase()}
                                    </span>
                                    <span className="selected-file-details">
                                        <span className="selected-file-name">{file.name}</span>
                                        <span className="selected-file-size">
                                            {formatFileSize(file.size)}
                                        </span>
                                    </span>
                                    <button
                                        className="remove-file-button"
                                        type="button"
                                        onClick={() => removeFile(index)}
                                        aria-label={`Remove ${file.name}`}
                                        disabled={uploading}
                                    >
                                        Remove
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                    <button className="upload-submit" type="button" onClick={uploadFiles}
                        disabled={disabled || uploading || files.length === 0 || !destinationId}>
                        {uploading ? `Uploading ${uploadStage} of ${files.length}…` : "Confirm folder & upload"}
                    </button>
                    {uploadMessage && <p role="status" className="upload-message">{uploadMessage}</p>}
                    {uploadError && <p role="alert" className="upload-error">{uploadError}</p>}
                </section>
                <aside className="upload-destination" aria-labelledby="destination-title">
                    <h2 id="destination-title">Save to folder</h2>
                    <p>Select the destination from your workspace folders.</p>
                    {folders.length === 0
                        ? <p>{disabled ? "Loading workspace folders..." : "Create a folder in the sidebar first."}</p>
                        : <div className="folder-picker">
                            {folders.map(folder => (
                                <label className="folder-picker-option" key={folder.id}>
                                    <input
                                        type="radio"
                                        name="upload-destination"
                                        value={folder.id}
                                        checked={destinationId === folder.id}
                                        onChange={() => onSelectFolder(folder.id)}
                                        disabled={disabled || uploading}
                                    />
                                    <span>{folderLabel(folder, folders)}</span>
                                    {folder.is_default && <small>Default</small>}
                                </label>
                            ))}
                        </div>}
                </aside>
            </div>
        </div>
    );
}
