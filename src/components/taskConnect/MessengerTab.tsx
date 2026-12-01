import React, { useEffect, useRef, useState } from 'react';
import { Send, ArrowLeft, MessageSquare } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { taskConnectService } from '../../services/taskConnect.service';
import { useToast } from '../../hooks/useToast';
import type { TcConnection, TcConversation, TcMessage } from '../../types';

function formatMessageTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

interface MessengerTabProps {
  currentUserId: string;
  acceptedConnections: TcConnection[];
  conversations: TcConversation[];
  selectedConversationId: string | null;
  onSelectConversation: (convId: string | null) => void;
  onRefreshConversations: () => Promise<void>;
}

export function MessengerTab({
  currentUserId,
  acceptedConnections,
  conversations,
  selectedConversationId,
  onSelectConversation,
  onRefreshConversations,
}: MessengerTabProps) {
  const { showToast } = useToast();
  const [messages, setMessages] = useState<TcMessage[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const activeConv =
    conversations.find((c) => c.id === selectedConversationId) || null;

  useEffect(() => {
    if (!selectedConversationId) {
      setMessages([]);
      return;
    }

    let cancelled = false;
    setLoadingMsgs(true);

    taskConnectService
      .getMessages(selectedConversationId)
      .then((list) => {
        if (cancelled) return;
        setMessages(list);
        taskConnectService
          .markConversationRead(selectedConversationId, currentUserId)
          .then(() => onRefreshConversations())
          .catch(() => {});
      })
      .catch((err) => {
        if (!cancelled) {
          showToast(err instanceof Error ? err.message : 'Cannot load chat', 'error');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingMsgs(false);
      });

    // Live real-time messages for active conversation
    const channel = supabase
      .channel(`tc_chat_${selectedConversationId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'tc_messages',
          filter: `conversation_id=eq.${selectedConversationId}`,
        },
        (payload) => {
          const incoming = payload.new as TcMessage;
          setMessages((prev) =>
            prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
          );
          if (incoming.sender_id !== currentUserId) {
            taskConnectService
              .markConversationRead(selectedConversationId, currentUserId)
              .then(() => onRefreshConversations())
              .catch(() => {});
          }
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedConversationId, currentUserId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleStartWithFriend = async (peerId: string) => {
    try {
      const conv = await taskConnectService.openOrCreateConversation(
        currentUserId,
        peerId
      );
      await onRefreshConversations();
      onSelectConversation(conv.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not open chat', 'error');
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConversationId || !draft.trim()) return;
    const text = draft.trim();
    setSending(true);
    try {
      const sent = await taskConnectService.sendMessage(
        selectedConversationId,
        currentUserId,
        text
      );
      setDraft('');
      setMessages((prev) =>
        prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]
      );
      onRefreshConversations();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to send message', 'error');
    } finally {
      setSending(false);
    }
  };

  // Connected friends without an existing conversation listed yet
  const friendsWithoutConv = acceptedConnections.filter((conn) => {
    const peerId = conn.peer?.id;
    if (!peerId) return false;
    return !conversations.some(
      (c) => c.participant_a === peerId || c.participant_b === peerId
    );
  });

  return (
    <div className={`tc-messenger-shell${activeConv ? ' chat-open' : ''}`}>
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
                  <div className="tc-conv-item-top">
                    <span className="tc-user-name">{c.peer?.display_name || 'Friend'}</span>
                    {(c.unread_count || 0) > 0 && (
                      <span className="tc-unread-pill">{c.unread_count}</span>
                    )}
                  </div>
                  <div className="tc-conv-preview">
                    {c.last_message_preview || 'No messages yet'}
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
                    <span className="tc-user-name">+ {conn.peer?.display_name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </aside>

      {/* Active Chat Panel */}
      <div className="tc-chat-pane">
        {!activeConv ? (
          <div className="tc-chat-empty">
            <MessageSquare size={28} style={{ opacity: 0.4 }} />
            <p>Select a conversation to view or send messages.</p>
          </div>
        ) : (
          <>
            <div className="tc-chat-topbar">
              <button
                type="button"
                className="btn-icon tc-chat-back-btn"
                onClick={() => onSelectConversation(null)}
                aria-label="Back to conversations"
              >
                <ArrowLeft size={16} />
              </button>
              <div>
                <div className="tc-user-name">{activeConv.peer?.display_name}</div>
                {activeConv.peer?.email && (
                  <div className="tc-user-email">{activeConv.peer.email}</div>
                )}
              </div>
            </div>

            <div className="tc-messages-scroll">
              {loadingMsgs ? (
                <div className="tc-empty">Loading messages…</div>
              ) : messages.length === 0 ? (
                <div className="tc-empty">Say hello to start your conversation.</div>
              ) : (
                messages.map((m) => {
                  const isMine = m.sender_id === currentUserId;
                  return (
                    <div
                      key={m.id}
                      className={`tc-msg-wrap${isMine ? ' mine' : ' theirs'}`}
                    >
                      <div className="tc-msg-sender">
                        {isMine ? 'You' : activeConv.peer?.display_name || 'Friend'}
                      </div>
                      <div className="tc-msg-bubble">{m.body}</div>
                      <div className="tc-msg-time">{formatMessageTime(m.created_at)}</div>
                    </div>
                  );
                })
              )}
              <div ref={endRef} />
            </div>

            <form onSubmit={handleSend} className="tc-chat-composer">
              <input
                type="text"
                className="form-input"
                placeholder="Write a message…"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={sending || !draft.trim()}
              >
                <Send size={15} />
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
