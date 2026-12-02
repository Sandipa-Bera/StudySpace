import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Send,
  ArrowLeft,
  MessageSquare,
  RefreshCw,
  AlertCircle,
  WifiOff,
  Check,
  CheckCheck,
  ShieldAlert,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { taskConnectService } from '../../services/taskConnect.service';
import { pushNotificationsService } from '../../services/pushNotifications.service';
import { useToast } from '../../hooks/useToast';
import type { TcConnection, TcConversation, TcMessage } from '../../types';

function getInitials(name?: string | null): string {
  const clean = (name || 'Friend').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

const AVATAR_TONES = [
  '#D48B85',
  '#7D9E7D',
  '#9A8EB8',
  '#C79A5B',
  '#6B8FB5',
  '#B87E8F',
];

function getAvatarColor(seed?: string | null): string {
  const s = seed || 'friend';
  let hash = 0;
  for (let i = 0; i < s.length; i++) {
    hash = (hash * 31 + s.charCodeAt(i)) | 0;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

function PeerAvatar({
  name,
  seed,
  size = 'md',
}: {
  name?: string | null;
  seed?: string | null;
  size?: 'sm' | 'md';
}) {
  return (
    <span
      className={`tc-avatar ${size}`}
      style={{ backgroundColor: getAvatarColor(seed || name) }}
      aria-hidden="true"
    >
      {getInitials(name)}
    </span>
  );
}

function formatMessageTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function formatConversationDate(iso: string): string {
  try {
    const d = new Date(iso);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

/**
 * Merges incoming messages into the existing conversation array without losing
 * concurrent Realtime events or creating duplicates, sorted chronologically.
 */
function mergeConversationMessages(
  existing: TcMessage[],
  incoming: TcMessage[],
  conversationId: string
): TcMessage[] {
  const byId = new Map<string, TcMessage>();

  for (const m of existing) {
    if (m.conversation_id === conversationId) {
      byId.set(m.id, m);
    }
  }
  for (const m of incoming) {
    if (m.conversation_id === conversationId) {
      const prev = byId.get(m.id);
      byId.set(m.id, prev ? { ...prev, ...m } : m);
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    const ta = Date.parse(a.created_at) || 0;
    const tb = Date.parse(b.created_at) || 0;
    if (ta !== tb) return ta - tb;
    return a.id.localeCompare(b.id);
  });
}

type RealtimeConnStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';

interface PendingOutgoingMessage {
  clientId: string;
  conversationId: string;
  body: string;
  createdAt: string;
  status: 'sending' | 'failed';
  error?: string;
}

interface MessengerTabProps {
  currentUserId: string;
  acceptedConnections: TcConnection[];
  conversations: TcConversation[];
  selectedConversationId: string | null;
  conversationAccessError?: string;
  onSelectConversation: (convId: string | null) => void;
  onRefreshConversations: () => Promise<void>;
}

export function MessengerTab({
  currentUserId,
  acceptedConnections,
  conversations,
  selectedConversationId,
  conversationAccessError,
  onSelectConversation,
  onRefreshConversations,
}: MessengerTabProps) {
  const { showToast } = useToast();
  const [messages, setMessages] = useState<TcMessage[]>([]);
  const [pendingQueue, setPendingQueue] = useState<PendingOutgoingMessage[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [connStatus, setConnStatus] = useState<RealtimeConnStatus>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connecting'
  );
  const [draft, setDraft] = useState('');
  const [reconnectAttempt, setReconnectAttempt] = useState(0);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // Refs keep callbacks & latest conversation IDs stable so Realtime subscriptions
  // never tear down during parent re-renders or conversation list updates.
  const onRefreshRef = useRef(onRefreshConversations);
  useEffect(() => {
    onRefreshRef.current = onRefreshConversations;
  }, [onRefreshConversations]);

  const activeConvIdRef = useRef<string | null>(selectedConversationId);

  const messagesCacheRef = useRef<Map<string, TcMessage[]>>(new Map());
  const backoffIndexRef = useRef(0);
  const needsCatchupRef = useRef(false);
  const shouldScrollToBottomRef = useRef(true);
  const prevRenderCountRef = useRef(0);

  const activeConv =
    conversations.find((c) => c.id === selectedConversationId) || null;

  const isPeerStillConnected = activeConv
    ? acceptedConnections.some((c) => {
        const peerId = c.requester_id === currentUserId ? c.receiver_id : c.requester_id;
        return peerId === activeConv.peer?.id;
      })
    : false;

  const isNearBottom = (): boolean => {
    const el = scrollContainerRef.current;
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };

  /**
   * Fetches full or delta history for a conversation and merges it into cache & state
   * without erasing newer Realtime messages that arrived during the network request.
   */
  const syncConversationMessages = useCallback(
    async (convId: string, options?: { showInitialSpinner?: boolean; deltaOnly?: boolean }) => {
      const showSpinner = Boolean(options?.showInitialSpinner);
      const cached = messagesCacheRef.current.get(convId) || [];

      if (showSpinner && cached.length === 0) {
        setLoadingMsgs(true);
      }
      setLoadError('');

      try {
        // On reconnect catchups, fetch with a 10s safety overlap behind the latest cached message
        let sinceIso: string | undefined;
        if (options?.deltaOnly && cached.length > 0) {
          const lastMs = Date.parse(cached[cached.length - 1].created_at);
          if (Number.isFinite(lastMs)) {
            sinceIso = new Date(Math.max(0, lastMs - 10_000)).toISOString();
          }
        }

        const fetched = await taskConnectService.getMessages(convId, sinceIso);
        const existingInCache = messagesCacheRef.current.get(convId) || [];
        const merged = mergeConversationMessages(existingInCache, fetched, convId);
        messagesCacheRef.current.set(convId, merged);

        // Ignore stale fetch if user already switched to a different conversation
        if (activeConvIdRef.current === convId) {
          setMessages(merged);
        }

        // Only mark unread messages read if there actually are unread peer messages
        const hasUnreadFromPeer = merged.some(
          (m) => m.sender_id !== currentUserId && !m.read_at
        );
        if (hasUnreadFromPeer) {
          await taskConnectService.markConversationRead(convId, currentUserId).catch(() => {});
          onRefreshRef.current().catch(() => {});
        }
      } catch (err) {
        // Keep previously loaded messages visible even if refresh fails!
        const hasExisting = (messagesCacheRef.current.get(convId) || []).length > 0;
        if (activeConvIdRef.current === convId && !hasExisting) {
          setLoadError(
            err instanceof Error ? err.message : 'Unable to load conversation messages.'
          );
        }
      } finally {
        if (activeConvIdRef.current === convId) {
          setLoadingMsgs(false);
        }
      }
    },
    [currentUserId]
  );

  // Sync active conversation ID to native Android bridge (optional suppression check)
  useEffect(() => {
    pushNotificationsService.setActiveConversationForNative(selectedConversationId);
    return () => {
      pushNotificationsService.setActiveConversationForNative(null);
    };
  }, [selectedConversationId]);

  // Hydrate conversation messages & reset scroll intent ONLY when switching conversation ID
  useEffect(() => {
    activeConvIdRef.current = selectedConversationId;
    prevRenderCountRef.current = 0;
    shouldScrollToBottomRef.current = true;
    backoffIndexRef.current = 0;
    needsCatchupRef.current = false;

    if (!selectedConversationId) {
      setMessages([]);
      setLoadError('');
      setLoadingMsgs(false);
      return;
    }

    const cached = messagesCacheRef.current.get(selectedConversationId) || [];
    setMessages(cached);
    setLoadError('');
    syncConversationMessages(selectedConversationId, {
      showInitialSpinner: cached.length === 0,
      deltaOnly: false,
    });
  }, [selectedConversationId, syncConversationMessages]);

  // Network & foreground resume listeners for clean catchup without breaking open chats
  useEffect(() => {
    const onOffline = () => {
      needsCatchupRef.current = true;
      setConnStatus('offline');
    };

    const onOnline = () => {
      needsCatchupRef.current = true;
      setConnStatus('reconnecting');
      const convId = activeConvIdRef.current;
      if (convId) {
        syncConversationMessages(convId, { deltaOnly: true });
      }
      onRefreshRef.current().catch(() => {});
      setReconnectAttempt((n) => n + 1);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        const convId = activeConvIdRef.current;
        if (convId) {
          syncConversationMessages(convId, { deltaOnly: true });
        }
        onRefreshRef.current().catch(() => {});
      }
    };

    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [syncConversationMessages]);

  // ONE stable Realtime subscription per active conversation + user
  useEffect(() => {
    if (!selectedConversationId) return;

    let isDisposing = false;
    let retryTimer: number | null = null;
    const convId = selectedConversationId;

    setConnStatus(navigator.onLine ? 'connecting' : 'offline');

    const channel = supabase
      .channel(`tc_chat_${convId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'tc_messages',
          filter: `conversation_id=eq.${convId}`,
        },
        (payload) => {
          if (isDisposing) return;
          const incoming = payload.new as TcMessage;
          if (incoming.conversation_id !== convId) return;

          if (isNearBottom()) {
            shouldScrollToBottomRef.current = true;
          }

          const existing = messagesCacheRef.current.get(convId) || [];
          const merged = mergeConversationMessages(existing, [incoming], convId);
          messagesCacheRef.current.set(convId, merged);

          if (activeConvIdRef.current === convId) {
            setMessages(merged);
          }

          if (incoming.sender_id !== currentUserId) {
            taskConnectService
              .markConversationRead(convId, currentUserId)
              .then(() => onRefreshRef.current())
              .catch(() => {});
          } else {
            onRefreshRef.current().catch(() => {});
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'tc_messages',
          filter: `conversation_id=eq.${convId}`,
        },
        (payload) => {
          if (isDisposing) return;
          const updated = payload.new as TcMessage;
          if (updated.conversation_id !== convId) return;

          const existing = messagesCacheRef.current.get(convId) || [];
          const merged = mergeConversationMessages(existing, [updated], convId);
          messagesCacheRef.current.set(convId, merged);

          if (activeConvIdRef.current === convId) {
            setMessages(merged);
          }
        }
      )
      .subscribe((status) => {
        if (isDisposing) return;

        if (status === 'SUBSCRIBED') {
          backoffIndexRef.current = 0;
          setConnStatus('live');
          if (needsCatchupRef.current) {
            needsCatchupRef.current = false;
            syncConversationMessages(convId, { deltaOnly: true });
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          needsCatchupRef.current = true;
          if (!navigator.onLine) {
            setConnStatus('offline');
            return;
          }
          setConnStatus('reconnecting');
          if (!retryTimer) {
            // Exponential backoff: 2s, 4s, 8s, 16s, 30s max
            const delayMs = Math.min(30_000, 2000 * Math.pow(2, backoffIndexRef.current));
            backoffIndexRef.current = Math.min(backoffIndexRef.current + 1, 5);
            retryTimer = window.setTimeout(() => {
              retryTimer = null;
              if (!isDisposing && navigator.onLine) {
                setReconnectAttempt((n) => n + 1);
              }
            }, delayMs);
          }
        }
      });

    return () => {
      isDisposing = true;
      if (retryTimer) clearTimeout(retryTimer);
      supabase.removeChannel(channel);
    };
  }, [selectedConversationId, currentUserId, reconnectAttempt, syncConversationMessages]);

  // Natural scrolling: scroll on initial chat open, own send, or when already near bottom
  useEffect(() => {
    const totalCount = messages.length + pendingQueue.length;
    if (totalCount === 0) return;

    const grew = totalCount > prevRenderCountRef.current;
    prevRenderCountRef.current = totalCount;

    if (shouldScrollToBottomRef.current || (grew && isNearBottom())) {
      const behavior: ScrollBehavior = shouldScrollToBottomRef.current ? 'auto' : 'smooth';
      shouldScrollToBottomRef.current = false;
      endRef.current?.scrollIntoView({ behavior });
    }
  }, [messages.length, pendingQueue.length]);

  const handleStartWithFriend = async (peerId: string) => {
    try {
      const conv = await taskConnectService.openOrCreateConversation(
        currentUserId,
        peerId
      );
      await onRefreshRef.current();
      onSelectConversation(conv.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not open chat', 'error');
    }
  };

  const dispatchMessage = async (clientId: string, convId: string, text: string) => {
    try {
      const sent = await taskConnectService.sendMessage(convId, currentUserId, text);
      setPendingQueue((prev) => prev.filter((p) => p.clientId !== clientId));

      shouldScrollToBottomRef.current = true;
      const existing = messagesCacheRef.current.get(convId) || [];
      const merged = mergeConversationMessages(existing, [sent], convId);
      messagesCacheRef.current.set(convId, merged);

      if (activeConvIdRef.current === convId) {
        setMessages(merged);
      }
      onRefreshRef.current().catch(() => {});
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send message';
      setPendingQueue((prev) =>
        prev.map((p) =>
          p.clientId === clientId ? { ...p, status: 'failed', error: msg } : p
        )
      );
      showToast(msg, 'error');
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConversationId || !draft.trim()) return;
    if (!isPeerStillConnected) {
      showToast('Messaging is restricted to accepted connections.', 'error');
      return;
    }

    const text = draft.trim();
    const clientId = `pending_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setDraft('');
    shouldScrollToBottomRef.current = true;
    setPendingQueue((prev) => [
      ...prev,
      {
        clientId,
        conversationId: selectedConversationId,
        body: text,
        createdAt: new Date().toISOString(),
        status: 'sending',
      },
    ]);

    await dispatchMessage(clientId, selectedConversationId, text);
  };

  const handleRetryPending = async (item: PendingOutgoingMessage) => {
    setPendingQueue((prev) =>
      prev.map((p) =>
        p.clientId === item.clientId ? { ...p, status: 'sending', error: undefined } : p
      )
    );
    await dispatchMessage(item.clientId, item.conversationId, item.body);
  };

  const handleDismissPending = (clientId: string) => {
    setPendingQueue((prev) => prev.filter((p) => p.clientId !== clientId));
  };

  const activePending = pendingQueue.filter(
    (p) => p.conversationId === selectedConversationId
  );

  const friendsWithoutConv = acceptedConnections.filter((conn) => {
    const peerId = conn.peer?.id;
    if (!peerId) return false;
    return !conversations.some(
      (c) => c.participant_a === peerId || c.participant_b === peerId
    );
  });

  const connStatusLabel =
    connStatus === 'live'
      ? 'Live'
      : connStatus === 'offline'
      ? 'Offline'
      : connStatus === 'reconnecting'
      ? 'Reconnecting…'
      : 'Connecting…';

  return (
    <div className={`tc-messenger-shell${activeConv || conversationAccessError ? ' chat-open' : ''}`}>
      {/* Conversations List */}
      <aside className="tc-conv-sidebar">
        <div className="tc-conv-header">Recent Conversations</div>

        {conversations.length === 0 && friendsWithoutConv.length === 0 ? (
          <div className="tc-empty" style={{ padding: '1.5rem 1rem' }}>
            Connect with a friend first to start chatting.
          </div>
        ) : (
          <div className="tc-conv-list">
            {conversations.map((c) => {
              const isSelected = c.id === selectedConversationId;
              return (
                <button
                  key={c.id}
                  type="button"
                  className={`tc-conv-item${isSelected ? ' active' : ''}`}
                  onClick={() => onSelectConversation(c.id)}
                >
                  <div className="tc-conv-row-layout">
                    <PeerAvatar name={c.peer?.display_name} seed={c.peer?.id} size="sm" />
                    <div className="tc-conv-row-body">
                      <div className="tc-conv-item-top">
                        <span className="tc-user-name tc-truncate">
                          {c.peer?.display_name || 'Friend'}
                        </span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
                          {c.last_message_at && (
                            <span className="tc-conv-time">
                              {formatConversationDate(c.last_message_at)}
                            </span>
                          )}
                          {(c.unread_count || 0) > 0 && (
                            <span className="tc-unread-pill">{c.unread_count}</span>
                          )}
                        </div>
                      </div>
                      <div className="tc-conv-preview">
                        {c.last_message_preview || 'No messages yet'}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}

            {friendsWithoutConv.length > 0 && (
              <div className="tc-start-chat-group">
                <div className="tc-start-chat-label">Start a conversation</div>
                {friendsWithoutConv.map((conn) => (
                  <button
                    key={conn.id}
                    type="button"
                    className="tc-conv-item start"
                    onClick={() => conn.peer && handleStartWithFriend(conn.peer.id)}
                  >
                    <div className="tc-conv-row-layout">
                      <PeerAvatar name={conn.peer?.display_name} seed={conn.peer?.id} size="sm" />
                      <div className="tc-conv-row-body">
                        <span className="tc-user-name tc-truncate">
                          {conn.peer?.display_name || 'Friend'}
                        </span>
                        <div className="tc-conv-preview">Tap to start a chat</div>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </aside>

      {/* Active Chat Panel */}
      <div className="tc-chat-pane">
        {conversationAccessError && !activeConv ? (
          <div className="tc-chat-empty" style={{ padding: '1.5rem' }}>
            <ShieldAlert size={28} style={{ color: 'var(--danger, #b91c1c)', opacity: 0.85 }} />
            <p style={{ maxWidth: '340px', margin: '0.5rem 0' }}>{conversationAccessError}</p>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onSelectConversation(null)}
            >
              View Conversations
            </button>
          </div>
        ) : !activeConv ? (
          <div className="tc-chat-empty">
            <MessageSquare size={28} style={{ opacity: 0.4 }} />
            <p>Select a conversation to view or send messages.</p>
          </div>
        ) : (
          <>
            <div className="tc-chat-topbar">
              <div className="tc-chat-topbar-left">
                <button
                  type="button"
                  className="btn-icon tc-chat-back-btn"
                  onClick={() => onSelectConversation(null)}
                  aria-label="Back to conversations"
                >
                  <ArrowLeft size={18} />
                </button>
                <PeerAvatar
                  name={activeConv.peer?.display_name}
                  seed={activeConv.peer?.id}
                  size="md"
                />
                <div className="tc-chat-peer-meta">
                  <div className="tc-user-name tc-truncate">{activeConv.peer?.display_name}</div>
                  {activeConv.peer?.email && (
                    <div className="tc-user-email tc-truncate">{activeConv.peer.email}</div>
                  )}
                </div>
              </div>

              <span
                className={`tc-realtime-status ${connStatus}`}
                title="Realtime connection status"
              >
                {connStatus === 'offline' ? (
                  <WifiOff size={12} />
                ) : (
                  <span className="tc-realtime-dot" />
                )}
                <span>{connStatusLabel}</span>
              </span>
            </div>

            <div ref={scrollContainerRef} className="tc-messages-scroll">
              {loadingMsgs && messages.length === 0 ? (
                <div className="tc-empty">Loading conversation…</div>
              ) : loadError && messages.length === 0 ? (
                <div className="tc-error-panel" style={{ margin: '1rem' }}>
                  <p style={{ marginBottom: '0.65rem' }}>{loadError}</p>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      syncConversationMessages(activeConv.id, { showInitialSpinner: true })
                    }
                  >
                    <RefreshCw size={13} /> Retry
                  </button>
                </div>
              ) : messages.length === 0 && activePending.length === 0 ? (
                <div className="tc-empty">Say hello to start your conversation.</div>
              ) : (
                <>
                  {messages.map((m, idx) => {
                    const isMine = m.sender_id === currentUserId;
                    const prevSameSender = idx > 0 && messages[idx - 1].sender_id === m.sender_id;
                    return (
                      <div
                        key={m.id}
                        className={`tc-msg-wrap${isMine ? ' mine' : ' theirs'}${
                          prevSameSender ? ' grouped' : ''
                        }`}
                      >
                        {!prevSameSender && (
                          <div className="tc-msg-sender">
                            {isMine ? 'You' : activeConv.peer?.display_name || 'Friend'}
                          </div>
                        )}
                        <div className="tc-msg-bubble">{m.body}</div>
                        <div className="tc-msg-meta">
                          <span className="tc-msg-time">{formatMessageTime(m.created_at)}</span>
                          {isMine && (
                            <span
                              className={`tc-msg-receipt${m.read_at ? ' read' : ''}`}
                              title={m.read_at ? 'Read' : 'Sent'}
                            >
                              {m.read_at ? <CheckCheck size={12} /> : <Check size={12} />}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {activePending.map((p) => (
                    <div key={p.clientId} className="tc-msg-wrap mine pending">
                      <div className="tc-msg-sender">You</div>
                      <div
                        className={`tc-msg-bubble${p.status === 'failed' ? ' failed' : ' sending'}`}
                      >
                        {p.body}
                      </div>
                      <div className="tc-msg-meta">
                        {p.status === 'sending' ? (
                          <span className="tc-msg-time">Sending…</span>
                        ) : (
                          <div className="tc-msg-failed-actions">
                            <AlertCircle size={12} />
                            <span>Not sent</span>
                            <button
                              type="button"
                              className="tc-msg-retry-link"
                              onClick={() => handleRetryPending(p)}
                            >
                              Retry
                            </button>
                            <button
                              type="button"
                              className="tc-msg-retry-link muted"
                              onClick={() => handleDismissPending(p.clientId)}
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </>
              )}
              <div ref={endRef} />
            </div>

            {!isPeerStillConnected ? (
              <div className="tc-chat-restricted">
                You are no longer connected with this user. Messaging is disabled.
              </div>
            ) : (
              <form onSubmit={handleSend} className="tc-chat-composer">
                <input
                  type="text"
                  className="form-input"
                  placeholder={
                    connStatus === 'offline'
                      ? 'You are offline — reconnect to send messages'
                      : 'Write a message…'
                  }
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onFocus={() => {
                    window.setTimeout(() => {
                      if (isNearBottom()) {
                        endRef.current?.scrollIntoView({ behavior: 'smooth' });
                      }
                    }, 220);
                  }}
                />
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={!draft.trim()}
                  aria-label="Send message"
                >
                  <Send size={15} />
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
