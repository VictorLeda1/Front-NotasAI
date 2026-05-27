"use client";

import type { ChangeEvent } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  Bot,
  FileBadge,
  FolderKanban,
  Send,
  Settings,
  UploadCloud,
  X,
} from "lucide-react";

const BACKEND_BASE_URL =
  process.env.NEXT_PUBLIC_BACKEND_API_URL ?? "http://127.0.0.1:8000";

const menuItems = [
  { label: "Gerador de Escrituras", icon: FileBadge },
  { label: "...", icon: FolderKanban },
];

type DocumentStatus = "idle" | "sending" | "success" | "error";

type UploadedDocument = {
  id: string;
  file: File;
  url: string;
  isImage: boolean;
  status: DocumentStatus;
  error?: string;
};

type BatchResponseCard = {
  id: string;
  fileNames: string[];
  content: string;
};

type BatchSendResult =
  | { ok: true; content: string }
  | { ok: false; error: string };

function formatFileSize(sizeInBytes: number): string {
  if (sizeInBytes < 1024) return `${sizeInBytes} B`;
  const sizeInKb = sizeInBytes / 1024;
  if (sizeInKb < 1024) return `${sizeInKb.toFixed(1)} KB`;
  return `${(sizeInKb / 1024).toFixed(2)} MB`;
}

function truncateText(value: string, maxLength = 120): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength)}...`;
}

function extractLmText(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;

  const maybeChoices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(maybeChoices) || maybeChoices.length === 0) return null;

  const content = (maybeChoices[0] as { message?: { content?: unknown } })?.message
    ?.content;
  if (typeof content === "string") return content.trim();

  if (Array.isArray(content)) {
    const textParts = content
      .filter((item): item is { type: string; text: string } => {
        if (!item || typeof item !== "object") return false;
        const typedItem = item as { type?: unknown; text?: unknown };
        return typedItem.type === "text" && typeof typedItem.text === "string";
      })
      .map((item) => item.text.trim())
      .filter(Boolean);

    if (textParts.length > 0) return textParts.join("\n");
  }

  return null;
}

async function sendImagesToBackend(
  files: File[],
): Promise<BatchSendResult> {
  const formData = new FormData();
  files.forEach((file) => formData.append("images", file));

  try {
    const response = await fetch(`${BACKEND_BASE_URL}/api/lmstudio/image/`, {
      method: "POST",
      body: formData,
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail =
        typeof payload?.detail === "string"
          ? payload.detail
          : `Falha no endpoint (${response.status}).`;
      return { ok: false, error: detail };
    }

    const content = extractLmText(payload) ?? JSON.stringify(payload);
    return { ok: true, content };
  } catch {
    return {
      ok: false,
      error: "Falha de conexao com o backend da API.",
    };
  }
}

export default function Home() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const objectUrlsRef = useRef<string[]>([]);

  const [activeMenu, setActiveMenu] = useState("Dashboard");
  const [uploadedDocuments, setUploadedDocuments] = useState<UploadedDocument[]>([]);
  const [batchResponses, setBatchResponses] = useState<BatchResponseCard[]>([]);
  const [modalDocumentId, setModalDocumentId] = useState<string | null>(null);
  const [status, setStatus] = useState("Nenhum documento enviado");
  const [isSending, setIsSending] = useState(false);

  useEffect(() => {
    return () => {
      objectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  useEffect(() => {
    if (!modalDocumentId) return;
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setModalDocumentId(null);
    }
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [modalDocumentId]);

  const modalDocument = useMemo(
    () =>
      uploadedDocuments.find((document) => document.id === modalDocumentId) ?? null,
    [uploadedDocuments, modalDocumentId],
  );

  const pendingDocuments = useMemo(
    () =>
      uploadedDocuments.filter(
        (document) => document.status === "idle" || document.status === "error",
      ),
    [uploadedDocuments],
  );

  function handleUploadChange(event: ChangeEvent<HTMLInputElement>) {
    const selectedFiles = Array.from(event.target.files ?? []);
    const imageFiles = selectedFiles.filter((file) =>
      file.type.toLowerCase().startsWith("image/"),
    );
    event.target.value = "";

    if (imageFiles.length === 0) {
      setStatus("Selecione pelo menos uma imagem.");
      return;
    }

    const createdDocuments = imageFiles.map((file, index) => {
      const url = URL.createObjectURL(file);
      objectUrlsRef.current.push(url);
      return {
        id: `${file.name}-${file.lastModified}-${index}-${Date.now()}`,
        file,
        url,
        isImage: true,
        status: "idle" as const,
      } satisfies UploadedDocument;
    });

    setUploadedDocuments((current) => [...current, ...createdDocuments]);
    setStatus(
      `${createdDocuments.length} imagem(ns) adicionada(s). Clique em "gerar escritura".`,
    );
  }

  async function handleSendToLmStudio() {
    if (pendingDocuments.length === 0 || isSending) {
      setStatus("Nao ha imagens pendentes para envio.");
      return;
    }

    const pendingIds = new Set(pendingDocuments.map((document) => document.id));
    const pendingFiles = pendingDocuments.map((document) => document.file);

    setIsSending(true);
    setUploadedDocuments((current) =>
      current.map((document) =>
        pendingIds.has(document.id)
          ? { ...document, status: "sending", error: undefined }
          : document,
      ),
    );
    setStatus(`Enviando ${pendingDocuments.length} imagem(ns) para o LM Studio...`);

    const result = await sendImagesToBackend(pendingFiles);

    if (result.ok) {
      setUploadedDocuments((current) =>
        current.map((document) =>
          pendingIds.has(document.id)
            ? { ...document, status: "success", error: undefined }
            : document,
        ),
      );
      setBatchResponses((current) => [
        {
          id: `batch-${Date.now()}`,
          fileNames: pendingDocuments.map((document) => document.file.name),
          content: result.content,
        },
        ...current,
      ]);
      setStatus("Processamento concluido com sucesso.");
    } else {
      setUploadedDocuments((current) =>
        current.map((document) =>
          pendingIds.has(document.id)
            ? { ...document, status: "error", error: result.error }
            : document,
        ),
      );
      setStatus(result.error);
    }

    setIsSending(false);
  }

  function openDocumentModal(documentId: string) {
    setModalDocumentId(documentId);
  }

  function closeModal() {
    setModalDocumentId(null);
  }

  function removeDocument(documentId: string) {
    const target = uploadedDocuments.find((document) => document.id === documentId);
    if (target) {
      URL.revokeObjectURL(target.url);
      objectUrlsRef.current = objectUrlsRef.current.filter(
        (url) => url !== target.url,
      );
    }

    const remaining = uploadedDocuments.filter(
      (document) => document.id !== documentId,
    );
    setUploadedDocuments(remaining);

    if (modalDocumentId === documentId) setModalDocumentId(null);

    if (remaining.length === 0) setStatus("Nenhum documento enviado");
  }

  return (
    <main className="dashboard-shell">
      <aside className="sidebar" aria-label="Main navigation">
        <div className="brand">
          <span>
            <UploadCloud size={19} strokeWidth={1.9} />
          </span>
          <div>
            <strong>Andre Alvares</strong>
            <small>Cartorio Torresan</small>
          </div>
        </div>

        <nav className="nav-menu" aria-label="Dashboard sections">
          {menuItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                className={activeMenu === item.label ? "nav-item active" : "nav-item"}
                key={item.label}
                onClick={() => setActiveMenu(item.label)}
                type="button"
              >
                <Icon size={17} strokeWidth={1.85} />
                {item.label}
              </button>
            );
          })}
        </nav>

        <button
          className={activeMenu === "Settings" ? "sidebar-settings active" : "sidebar-settings"}
          onClick={() => setActiveMenu("Settings")}
          type="button"
        >
          <Settings size={17} strokeWidth={1.85} />
          Settings
        </button>
      </aside>

      <section className="dashboard-content">
        <section className="frame" aria-label="Upload project documents">
          <section className="panel">
            <header className="panel-header">
              <div>
                <h1>
                  Bot Escritura
                  <span>
                    <Bot size={17} strokeWidth={1.8} />
                  </span>
                  <br />
                  <em>Nunca foi tao facil fazer uma escritura!</em>
                </h1>
                <p>Selecione varias imagens e envie em lote para o LM Studio.</p>
              </div>
            </header>

            <div className="divider" />

            <input
              ref={fileInputRef}
              className="file-input"
              onChange={handleUploadChange}
              type="file"
              multiple
              accept="image/*"
            />

            <button
              className={uploadedDocuments.length > 0 ? "upload-box has-file" : "upload-box"}
              onClick={() => fileInputRef.current?.click()}
              type="button"
              disabled={isSending}
            >
              <span className="upload-icon">
                <ArrowUp size={16} strokeWidth={1.9} />
              </span>
              <span className="upload-title">
                {uploadedDocuments.length > 0
                  ? `${uploadedDocuments.length} imagem(ns) na lista`
                  : "Upload de imagens"}
              </span>
              <span className="upload-meta">
                Clique para adicionar uma ou mais imagens.
              </span>
            </button>

            <button
              className="send-button"
              type="button"
              onClick={handleSendToLmStudio}
              disabled={isSending || pendingDocuments.length === 0}
            >
              <Send size={15} strokeWidth={2} />
              {isSending ? "gerar escritura..." : "gerar escritura"}
            </button>

            <div className="documents-layout">
              <section className="documents-card">
                <header className="documents-card-head">
                  <span>Imagens Enviadas</span>
                  <small>{uploadedDocuments.length} arquivo(s)</small>
                </header>

                {uploadedDocuments.length === 0 ? (
                  <div className="documents-empty">
                    Nenhuma imagem ainda. Envie arquivos para processar no LM Studio.
                  </div>
                ) : (
                  <ul className="documents-list">
                    {uploadedDocuments.map((document) => (
                      <li className="documents-item" key={document.id}>
                        <button
                          className={
                            modalDocumentId === document.id
                              ? "document-select active"
                              : "document-select"
                          }
                          onClick={() => openDocumentModal(document.id)}
                          type="button"
                        >
                          <strong>{document.file.name}</strong>
                          <small>{formatFileSize(document.file.size)}</small>
                          {document.status === "idle" && (
                            <span className="document-ai-status sending">Aguardando envio.</span>
                          )}
                          {document.status === "sending" && (
                            <span className="document-ai-status sending">
                              Enviando para backend...
                            </span>
                          )}
                          {document.status === "success" && (
                            <span className="document-ai-status success">
                              Processada com sucesso.
                            </span>
                          )}
                          {document.status === "error" && (
                            <span className="document-ai-status error">
                              {truncateText(document.error ?? "Erro ao processar imagem.")}
                            </span>
                          )}
                        </button>
                        <button
                          className="document-remove"
                          onClick={() => removeDocument(document.id)}
                          type="button"
                          aria-label={`Remove ${document.file.name}`}
                        >
                          <X size={14} strokeWidth={2} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            <div className="lm-content-layout">
              <section className="lm-content-card">
                <header className="lm-content-card-head">
                  <span>Resposta do LM Studio</span>
                  <small>{batchResponses.length} resposta(s)</small>
                </header>

                {batchResponses.length === 0 ? (
                  <div className="lm-content-empty">
                    As respostas de conteudo aparecem aqui apos o processamento.
                  </div>
                ) : (
                  <ul className="lm-content-list">
                    {batchResponses.map((item) => (
                      <li className="lm-content-item" key={item.id}>
                        <strong>{item.fileNames.join(", ")}</strong>
                        <p>{item.content}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            <div className="status-row">
              <span />
              {status}
            </div>
          </section>
        </section>
      </section>

      {modalDocument && (
        <div className="preview-modal-overlay" onClick={closeModal}>
          <section
            className="preview-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`Preview of ${modalDocument.file.name}`}
            onClick={(event) => event.stopPropagation()}
          >
            <header className="preview-modal-head">
              <strong>{modalDocument.file.name}</strong>
              <button
                className="preview-modal-close"
                onClick={closeModal}
                type="button"
                aria-label="Close preview"
              >
                <X size={16} strokeWidth={2.1} />
              </button>
            </header>
            <div className="preview-modal-body">
              <img
                className="preview-modal-image"
                src={modalDocument.url}
                alt={modalDocument.file.name}
              />
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
