import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Send, Square } from "lucide-react";
import { api, unwrap } from "../../bridge";
import { Markdown } from "../Markdown";
import type { BtwRecord, Toast } from "../../types";
import {
  applyBtwDelta,
  btwTurns,
  mergeBtwRecord,
  openBtwRecordFromHistory,
  parseBtwRecord,
} from "../../lib/rightPanel";
import { t } from "../../lib/i18n";

interface TempChatTabProps {
  workspace: string;
  sessionId: string;
  recordId: string | null;
  kernelReady: boolean;
  onUpdateTab: (patch: { recordId?: string | null; title?: string }) => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

function sameWorkspace(a: string, b: string): boolean {
  return a.replace(/\\/g, "/").toLowerCase() === b.replace(/\\/g, "/").toLowerCase();
}

function latestTurn(record: BtwRecord) {
  const turns = btwTurns(record);
  return turns[turns.length - 1];
}

export function TempChatTab({ workspace, sessionId, recordId, kernelReady, onUpdateTab, onToast }: TempChatTabProps) {
  const [record, setRecord] = useState<BtwRecord | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [input, setInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [kernelLost, setKernelLost] = useState(false);
  const recordRef = useRef<BtwRecord | null>(null);
  const recordIdRef = useRef<string | null>(recordId);
  const pendingQuestionRef = useRef<string | null>(null);
  const deltaBufferRef = useRef<Map<string, string>>(new Map());
  const bodyRef = useRef<HTMLDivElement>(null);
  const onUpdateTabRef = useRef(onUpdateTab);
  onUpdateTabRef.current = onUpdateTab;
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  const commitRecord = useCallback((next: BtwRecord | null) => {
    recordRef.current = next;
    setRecord(next);
    if (!next) return;
    const buffered = deltaBufferRef.current.get(next.id);
    if (buffered) {
      deltaBufferRef.current.delete(next.id);
      const merged = applyBtwDelta(next, next.id, buffered);
      recordRef.current = merged;
      setRecord(merged);
    }
  }, []);

  useEffect(() => {
    recordIdRef.current = recordId;
  }, [recordId]);

  useEffect(() => {
    setKernelLost(false);
    if (!recordId) {
      commitRecord(null);
      setLoadingHistory(false);
      setHistoryError("");
      return;
    }
    if (!kernelReady) return;
    let canceled = false;
    setLoadingHistory(true);
    setHistoryError("");
    unwrap(api.kernelCommand(workspace, { type: "get_btw_history" }))
      .then((data) => {
        if (canceled) return;
        const rawRecords =
          Array.isArray(data)
            ? data
            : data && typeof data === "object" && "records" in data && Array.isArray(data.records)
              ? data.records
              : [];
        const found = openBtwRecordFromHistory(rawRecords, recordId);
        if (found) {
          recordIdRef.current = found.id;
          commitRecord(found);
        } else {
          recordIdRef.current = null;
          commitRecord(null);
          onUpdateTabRef.current({ recordId: null });
        }
      })
      .catch((err) => {
        if (!canceled) setHistoryError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!canceled) setLoadingHistory(false);
      });
    return () => {
      canceled = true;
    };
  }, [workspace, recordId, kernelReady, commitRecord]);

  useEffect(() => {
    const offFrame = api.onFrame(({ workspace: frameWorkspace, frame }) => {
      if (!sameWorkspace(frameWorkspace, workspace)) return;
      if (frame.type === "btw_record") {
        const incoming = parseBtwRecord(frame.record);
        if (!incoming) return;
        const current = recordRef.current;
        if (current && current.id === incoming.id) {
          commitRecord(mergeBtwRecord(current, incoming));
          return;
        }
        if (!recordIdRef.current && pendingQuestionRef.current && incoming.question === pendingQuestionRef.current) {
          pendingQuestionRef.current = null;
          recordIdRef.current = incoming.id;
          onUpdateTabRef.current({ recordId: incoming.id });
          commitRecord(incoming);
          return;
        }
        if (recordIdRef.current === incoming.id) commitRecord(mergeBtwRecord(current, incoming));
        return;
      }
      if (frame.type === "btw_delta") {
        const id = typeof frame.recordId === "string" ? frame.recordId : "";
        const delta = typeof frame.delta === "string" ? frame.delta : "";
        if (!id || !delta) return;
        const current = recordRef.current;
        if (current && current.id === id) {
          commitRecord(applyBtwDelta(current, id, delta));
        } else {
          deltaBufferRef.current.set(id, (deltaBufferRef.current.get(id) ?? "") + delta);
        }
      }
    });
    const offExit = api.onKernelExit((payload) => {
      if (sameWorkspace(payload.workspace, workspace)) setKernelLost(true);
    });
    return () => {
      offFrame();
      offExit();
    };
  }, [workspace, commitRecord]);

  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [record]);

  const turns = useMemo(() => (record ? btwTurns(record) : []), [record]);
  const running = record ? latestTurn(record).status === "running" : false;
  const canSend = kernelReady && !kernelLost && !!sessionId && !running && !submitting;

  const send = async () => {
    const question = input.trim();
    if (!question || !canSend) return;
    setSubmitting(true);
    pendingQuestionRef.current = recordIdRef.current ? null : question;
    setInput("");
    try {
      const command: Record<string, unknown> = { type: "btw", question };
      if (recordIdRef.current) command.recordId = recordIdRef.current;
      const data = await unwrap(api.kernelCommand(workspace, command));
      const rawRecord = data && typeof data === "object" && "record" in data ? data.record : undefined;
      const incoming = parseBtwRecord(rawRecord);
      if (incoming) {
        if (!recordIdRef.current) {
          recordIdRef.current = incoming.id;
          onUpdateTabRef.current({ recordId: incoming.id });
        }
        pendingQuestionRef.current = null;
        commitRecord(mergeBtwRecord(recordRef.current, incoming));
      }
    } catch (err) {
      pendingQuestionRef.current = null;
      setInput(question);
      onToastRef.current("error", err instanceof Error ? err.message : String(err), t("临时对话"));
    } finally {
      setSubmitting(false);
    }
  };

  const cancel = async () => {
    try {
      const command: Record<string, unknown> = { type: "btw_cancel" };
      if (recordIdRef.current) command.recordId = recordIdRef.current;
      await unwrap(api.kernelCommand(workspace, command));
    } catch (err) {
      onToastRef.current("error", err instanceof Error ? err.message : String(err), t("停止临时对话失败"));
    }
  };

  return (
    <div className="rp-btw">
      <div className="rp-btw-hint">{t("继承当前会话上下文 · 只读 · 不写入主对话")}</div>
      <div className="rp-btw-body" ref={bodyRef}>
        {!sessionId && <div className="rp-empty">{t("进入会话后才能使用临时对话")}</div>}
        {sessionId && !kernelReady && <div className="rp-empty">{t("等待执行内核就绪…")}</div>}
        {sessionId && kernelReady && loadingHistory && (
          <div className="rp-empty">
            <Loader2 size={15} className="spin" /> {t("正在恢复临时对话…")}</div>
        )}
        {sessionId && kernelReady && !loadingHistory && historyError && (
          <div className="rp-empty rp-error">{t("无法加载临时对话：")}{historyError}</div>
        )}
        {sessionId && kernelReady && !loadingHistory && !historyError && turns.length === 0 && (
          <div className="rp-btw-empty">
            <div className="rp-btw-empty-title">{t("临时对话")}</div>
            <div className="rp-btw-empty-desc">
              {t("就当前任务快速提问，不会写入主对话。关闭标签页后不再显示。")}</div>
          </div>
        )}
        {turns.map((turn, index) => (
          <div className="rp-btw-turn" key={`${index}-${turn.createdAt}`}>
            <div className="rp-btw-question">{turn.question}</div>
            <div className="rp-btw-answer">
              {turn.answer ? (
                <Markdown text={turn.answer} />
              ) : turn.status === "running" ? (
                <div className="rp-btw-thinking">
                  <Loader2 size={14} className="spin" /> {t("正在思考…")}</div>
              ) : null}
              {turn.status === "error" && <div className="rp-btw-status is-error">{turn.error || t("回答失败")}</div>}
              {turn.status === "cancelled" && <div className="rp-btw-status">{t("已停止")}</div>}
            </div>
          </div>
        ))}
        {kernelLost && <div className="rp-btw-status is-error">{t("执行内核已退出，请重新进入会话后再试")}</div>}
      </div>
      <div className="rp-btw-composer">
        <textarea
          value={input}
          rows={2}
          placeholder={running ? t("正在回答…") : t("问点什么（Enter 发送，Shift+Enter 换行）")}
          disabled={!canSend}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send();
            }
          }}
        />
        {running ? (
          <button type="button" className="rp-btw-send is-stop" title={t("停止")} onClick={() => void cancel()}>
            <Square size={14} />
          </button>
        ) : (
          <button
            type="button"
            className="rp-btw-send"
            title={t("发送")}
            disabled={!canSend || !input.trim()}
            onClick={() => void send()}
          >
            {submitting ? <Loader2 size={14} className="spin" /> : <Send size={14} />}
          </button>
        )}
      </div>
    </div>
  );
}
