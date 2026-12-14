import { useEffect, useRef, useState } from "react";
import Cleaner from "../workers/cleaner.worker?worker&inline";
import type { Settings } from "../core/model";
import type { Preview, Request, Response } from "../workers/protocol";
import { useLocale } from "../i18n/context";

type Failure = Extract<Response, { type: "error" }>;
interface View {
  status: "loading" | "ready" | "working" | "failed";
  sheets: string[];
  preview?: Preview;
  pending?: Settings;
  error?: Failure;
}

function download({ data, name }: Extract<Response, { type: "download" }>) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(data);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => {
    URL.revokeObjectURL(link.href);
  }, 60_000);
}

function receive({ preview, sheets }: View, data: Response): View {
  const ready: View = { status: "ready", sheets };
  if (preview) ready.preview = preview;
  switch (data.type) {
    case "sheets":
      return { status: "ready", sheets: data.sheets };
    case "preview":
      return { ...ready, preview: data.preview, sheets: data.preview.sheets };
    case "page":
      if (preview) ready.preview = { ...preview, page: data.page };
      return ready;
    case "error":
      if (preview && data.settings) ready.preview = { ...preview, settings: data.settings };
      return { ...ready, error: data, status: data.code === "worker" ? "failed" : "ready" };
    default:
      return ready;
  }
}

function crashed(error: unknown): Failure {
  console.error(error);
  return { type: "error", code: "worker", details: [] };
}

function useSession() {
  const [view, update] = useState<View>({ status: "loading", sheets: [] });
  const current = useRef<Worker | null>(null);
  useEffect(() => {
    function fail(error: unknown) {
      update({ status: "failed", error: crashed(error), sheets: [] });
    }
    try {
      const worker = new Cleaner();
      current.current = worker;
      worker.onerror = fail;
      worker.onmessageerror = fail;
      worker.onmessage = ({ data }: MessageEvent<Response>) => {
        if (worker !== current.current) return;
        try {
          if (data.type === "download") download(data);
          update((old) => receive(old, data));
        } catch (error) {
          fail(error);
        }
      };
      return () => {
        current.current = null;
        worker.terminate();
      };
    } catch (error) {
      fail(error);
    }
  }, []);
  return { view, update, current };
}

export function useCleaner() {
  const { language } = useLocale();
  const [opened, remember] = useState<Extract<Request, { type: "open" }>>();
  const { view, update, current } = useSession();
  const { pending, preview, status, sheets, error } = view;
  function send(request: Request) {
    if (status !== "ready" || !current.current) return;
    const next: View = { status: "working", sheets };
    if (request.type === "open") {
      remember(request);
      next.sheets = [];
    } else if (request.type !== "select" && preview) {
      next.preview = preview;
    }
    if (request.type === "clean") next.pending = request.settings;
    update(next);
    try {
      current.current.postMessage(request.type === "clean" ? { language, ...request } : request);
    } catch (cause) {
      update({ status: "failed", error: crashed(cause), sheets: [] });
    }
  }

  return {
    // Keep the committed preview intact while controlled inputs show the requested settings.
    preview: preview && pending ? { ...preview, settings: pending } : preview,
    sheets,
    status,
    error,
    file: opened?.file,
    options: opened?.options,
    retryText:
      ["encoding", "corrupt", "cells", "dimensions"].includes(error?.code ?? "") &&
      /\.(csv|txt)$/i.test(opened?.file.name ?? ""),
    send,
    open: (next: File) => {
      send({ type: "open", file: next, language, options: {} });
    },
  };
}

export type Session = ReturnType<typeof useCleaner>;
