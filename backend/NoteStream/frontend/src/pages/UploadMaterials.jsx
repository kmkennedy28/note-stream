import { useRef, useState } from "react";
import "./UploadMaterials.css";

export default function UploadMaterials() {
    const [files, setFiles] = useState([]);
    const [isDragging, setIsDragging] = useState(false);
    const fileInputRef = useRef(null);

    const addFiles = (selectedFiles) => {
        setFiles((currentFiles) => [...currentFiles, ...Array.from(selectedFiles)]);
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

    const formatFileSize = (size) => {
        if (size < 1024) return `${size} B`;
        if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
        return `${(size / (1024 * 1024)).toFixed(1)} MB`;
    };

    return (
        <div className="upload-page">
            <div className="upload-layout">
                <section className="upload-section" aria-labelledby="upload-title">

                    <p className="upload-description">
                        Select files from your device or drag them below.
                    </p>

                    <input
                        ref={fileInputRef}
                        className="upload-file-input"
                        type="file"
                        multiple
                        onChange={handleFileSelection}
                        aria-label="Select files to upload"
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
                            You can select multiple files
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
                                    >
                                        Remove
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            </div>
        </div>
    );
}
