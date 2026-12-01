import React, { useState } from 'react';
import {
  UserPlus,
  Search,
  Check,
  X,
  MessageSquare,
  Send,
  UserMinus,
  Clock,
} from 'lucide-react';
import { taskConnectService } from '../../services/taskConnect.service';
import { useToast } from '../../hooks/useToast';
import { Modal } from '../ui/Modal';
import type { TcConnection, TcUserProfile } from '../../types';

interface ConnectionsTabProps {
  currentUserId: string;
  connections: TcConnection[];
  onRefresh: () => Promise<void>;
  onOpenChatWith: (peerId: string) => void;
  onAssignToPeer: (peerId: string) => void;
}

export function ConnectionsTab({
  currentUserId,
  connections,
  onRefresh,
  onOpenChatWith,
  onAssignToPeer,
}: ConnectionsTabProps) {
  const { showToast } = useToast();

  const [emailQuery, setEmailQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [foundUser, setFoundUser] = useState<TcUserProfile | null>(null);
  const [lookupSearched, setLookupSearched] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<TcConnection | null>(null);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = emailQuery.trim();
    if (!trimmed) return;

    setSearching(true);
    setLookupError('');
    setFoundUser(null);
    setLookupSearched(false);

    try {
      const user = await taskConnectService.findUserByEmail(trimmed);
      setFoundUser(user);
      setLookupSearched(true);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Lookup failed.');
    } finally {
      setSearching(false);
    }
  };

  const handleSendRequest = async (receiverId: string) => {
    setBusyId(receiverId);
    try {
      await taskConnectService.sendConnectionRequest(currentUserId, receiverId);
      showToast('Connection request sent');
      setFoundUser(null);
      setLookupSearched(false);
      setEmailQuery('');
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to send request', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRespond = async (connId: string, decision: 'accepted' | 'rejected') => {
    setBusyId(connId);
    try {
      await taskConnectService.respondToConnectionRequest(connId, decision);
      showToast(decision === 'accepted' ? 'Connection accepted' : 'Request declined');
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelSent = async (connId: string) => {
    setBusyId(connId);
    try {
      await taskConnectService.cancelConnectionRequest(connId);
      showToast('Request cancelled');
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to cancel', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveConnection = async () => {
    if (!removeTarget) return;
    setBusyId(removeTarget.id);
    try {
      await taskConnectService.removeConnection(removeTarget.id);
      showToast('Connection removed');
      setRemoveTarget(null);
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to remove connection', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const accepted = connections.filter((c) => c.status === 'accepted');
  const incomingPending = connections.filter(
    (c) => c.status === 'pending' && c.receiver_id === currentUserId
  );
  const sentPending = connections.filter(
    (c) => c.status === 'pending' && c.requester_id === currentUserId
  );
  const pastHistory = connections.filter(
    (c) => c.status === 'rejected' || c.status === 'cancelled'
  );

  // Check if foundUser already has an active/pending connection
  const existingWithFound = foundUser
    ? connections.find(
        (c) =>
          (c.status === 'pending' || c.status === 'accepted') &&
          (c.requester_id === foundUser.id || c.receiver_id === foundUser.id)
      )
    : undefined;

  return (
    <div className="tc-tab-stack">
      {/* Add Connection by Exact Email */}
      <section className="tc-panel">
        <div className="tc-panel-header">
          <h2 className="tc-panel-title">Connect by Email</h2>
          <span className="tc-panel-sub">
            Enter a friend's exact registered email address to send a connection request.
          </span>
        </div>

        <form onSubmit={handleSearch} className="tc-search-form">
          <input
            type="email"
            className="form-input"
            placeholder="friend@example.com"
            value={emailQuery}
            onChange={(e) => setEmailQuery(e.target.value)}
            required
          />
          <button type="submit" className="btn btn-primary" disabled={searching}>
            <Search size={15} />
            <span>{searching ? 'Looking up…' : 'Find User'}</span>
          </button>
        </form>

        {lookupError && <p className="form-error">{lookupError}</p>}

        {lookupSearched && !foundUser && (
          <div className="tc-inline-note">
            No other registered user matched that exact email address.
          </div>
        )}

        {foundUser && (
          <div className="tc-found-user-row">
            <div>
              <div className="tc-user-name">{foundUser.display_name}</div>
              <div className="tc-user-email">{foundUser.email}</div>
            </div>
            {existingWithFound ? (
              <span className={`tc-status-badge ${existingWithFound.status}`}>
                {existingWithFound.status === 'accepted' ? 'Connected' : 'Pending'}
              </span>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => handleSendRequest(foundUser.id)}
                disabled={busyId === foundUser.id}
              >
                <UserPlus size={14} />
                <span>{busyId === foundUser.id ? 'Sending…' : 'Send Request'}</span>
              </button>
            )}
          </div>
        )}
      </section>

      {/* Incoming Pending Requests */}
      {incomingPending.length > 0 && (
        <section className="tc-panel">
          <div className="tc-panel-header">
            <h2 className="tc-panel-title">
              Incoming Requests ({incomingPending.length})
            </h2>
          </div>
          <div className="tc-list">
            {incomingPending.map((conn) => (
              <div key={conn.id} className="tc-row">
                <div className="tc-row-info">
                  <div className="tc-user-name">{conn.peer?.display_name}</div>
                  {conn.peer?.email && <div className="tc-user-email">{conn.peer.email}</div>}
                  <span className="tc-status-badge pending">Pending your reply</span>
                </div>
                <div className="tc-row-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => handleRespond(conn.id, 'accepted')}
                    disabled={busyId === conn.id}
                  >
                    <Check size={14} /> Accept
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => handleRespond(conn.id, 'rejected')}
                    disabled={busyId === conn.id}
                  >
                    <X size={14} /> Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Sent Pending Requests */}
      {sentPending.length > 0 && (
        <section className="tc-panel">
          <div className="tc-panel-header">
            <h2 className="tc-panel-title">Sent Requests ({sentPending.length})</h2>
          </div>
          <div className="tc-list">
            {sentPending.map((conn) => (
              <div key={conn.id} className="tc-row">
                <div className="tc-row-info">
                  <div className="tc-user-name">{conn.peer?.display_name}</div>
                  {conn.peer?.email && <div className="tc-user-email">{conn.peer.email}</div>}
                  <span className="tc-status-badge pending">
                    <Clock size={11} /> Pending
                  </span>
                </div>
                <div className="tc-row-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => handleCancelSent(conn.id)}
                    disabled={busyId === conn.id}
                  >
                    Cancel Request
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Accepted Connections */}
      <section className="tc-panel">
        <div className="tc-panel-header">
          <h2 className="tc-panel-title">Connected Friends ({accepted.length})</h2>
        </div>

        {accepted.length === 0 ? (
          <div className="tc-empty">
            No accepted connections yet. Search a friend's email above to connect.
          </div>
        ) : (
          <div className="tc-list">
            {accepted.map((conn) => (
              <div key={conn.id} className="tc-row">
                <div className="tc-row-info">
                  <div className="tc-user-name">{conn.peer?.display_name}</div>
                  {conn.peer?.email && <div className="tc-user-email">{conn.peer.email}</div>}
                  <span className="tc-status-badge accepted">Connected</span>
                </div>
                <div className="tc-row-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => conn.peer && onOpenChatWith(conn.peer.id)}
                  >
                    <MessageSquare size={14} /> Message
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => conn.peer && onAssignToPeer(conn.peer.id)}
                  >
                    <Send size={14} /> Assign
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm tc-danger-text"
                    onClick={() => setRemoveTarget(conn)}
                    title="Remove connection"
                    aria-label="Remove connection"
                  >
                    <UserMinus size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Past Rejected / Cancelled Requests */}
      {pastHistory.length > 0 && (
        <section className="tc-panel muted">
          <div className="tc-panel-header">
            <h3 className="tc-panel-title" style={{ fontSize: '0.92rem' }}>
              Closed Requests ({pastHistory.length})
            </h3>
          </div>
          <div className="tc-list">
            {pastHistory.slice(0, 5).map((conn) => (
              <div key={conn.id} className="tc-row">
                <div className="tc-row-info">
                  <span className="tc-user-name">{conn.peer?.display_name}</span>
                  <span className={`tc-status-badge ${conn.status}`}>
                    {conn.status === 'rejected' ? 'Rejected' : 'Cancelled'}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => taskConnectService.removeConnection(conn.id).then(onRefresh)}
                >
                  Dismiss
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Remove Connection Confirmation */}
      {removeTarget && (
        <Modal title="Remove Connection" onClose={() => setRemoveTarget(null)}>
          <p className="tc-modal-copy">
            Remove <strong>{removeTarget.peer?.display_name}</strong> from your connections?
            You will no longer see each other's shared tasks or send messages until connected again.
          </p>
          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setRemoveTarget(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={handleRemoveConnection}
              disabled={busyId === removeTarget.id}
            >
              {busyId === removeTarget.id ? 'Removing…' : 'Remove Connection'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
