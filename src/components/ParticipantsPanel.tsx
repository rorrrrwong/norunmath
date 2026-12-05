import React, { useState } from 'react';
import type { Expense, Participant } from '../types';

interface ParticipantsPanelProps {
  participants: Participant[];
  expenses: Expense[];
  onAddParticipant: (name: string) => void;
  onRenameParticipant: (id: string, newName: string) => void;
  onRemoveParticipant: (id: string) => void;
}

export const ParticipantsPanel: React.FC<ParticipantsPanelProps> = ({
  participants,
  expenses,
  onAddParticipant,
  onRenameParticipant,
  onRemoveParticipant,
}) => {
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [error, setError] = useState<string | null>(null);

  function isReferenced(pid: string): boolean {
    return expenses.some(
      (exp) =>
        exp.payers.some((p) => p.participantId === pid && p.amount > 0) ||
        exp.splits.some((s) => s.participantId === pid && s.included)
    );
  }

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const trimmed = newName.trim();
    if (!trimmed) return;
    if (participants.some((p) => p.name.toLowerCase() === trimmed.toLowerCase())) {
      setError('A participant with that name already exists.');
      return;
    }
    onAddParticipant(trimmed);
    setNewName('');
  }

  function handleSaveRename(id: string) {
    const trimmed = editingName.trim();
    if (!trimmed) return;
    if (
      participants.some(
        (p) => p.id !== id && p.name.toLowerCase() === trimmed.toLowerCase()
      )
    ) {
      setError('A participant with that name already exists.');
      return;
    }
    onRenameParticipant(id, trimmed);
    setEditingId(null);
    setError(null);
  }

  function handleDelete(id: string) {
    setError(null);
    if (participants.length <= 1) {
      setError('A trip must have at least one participant.');
      return;
    }
    if (isReferenced(id)) {
      setError('Cannot remove a participant who is part of existing expenses.');
      return;
    }
    onRemoveParticipant(id);
  }

  return (
    <section className="card" aria-labelledby="participants-heading">
      <div className="card-header">
        <h2 id="participants-heading" className="card-title">
          Participants ({participants.length})
        </h2>
      </div>

      <div className="participant-chips">
        {participants.map((p) =>
          editingId === p.id ? (
            <div key={p.id} className="inline-add" style={{ alignItems: 'center' }}>
              <input
                className="input input-sm"
                style={{ width: '120px' }}
                value={editingName}
                onChange={(e) => setEditingName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSaveRename(p.id);
                  } else if (e.key === 'Escape') {
                    setEditingId(null);
                  }
                }}
                autoFocus
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => handleSaveRename(p.id)}
              >
                Save
              </button>
            </div>
          ) : (
            <span key={p.id} className="chip">
              <span>{p.name}</span>
              <button
                type="button"
                className="chip-btn"
                title={`Rename ${p.name}`}
                aria-label={`Rename ${p.name}`}
                onClick={() => {
                  setEditingId(p.id);
                  setEditingName(p.name);
                  setError(null);
                }}
              >
                ✎
              </button>
              <button
                type="button"
                className="chip-btn danger"
                title={`Remove ${p.name}`}
                aria-label={`Remove ${p.name}`}
                onClick={() => handleDelete(p.id)}
              >
                ×
              </button>
            </span>
          )
        )}
      </div>

      <form onSubmit={handleAdd} className="inline-add" autoComplete="off">
        <label className="sr-only" htmlFor="input-add-participant">
          Add participant name
        </label>
        <input
          id="input-add-participant"
          className="input input-sm"
          type="text"
          placeholder="Add person (e.g., Dave)"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          autoComplete="off"
        />
        <button id="btn-add-participant" type="submit" className="btn btn-secondary btn-sm">
          Add
        </button>
      </form>

      {error && (
        <div className="banner banner-error" style={{ marginTop: '10px' }} role="alert">
          <span>{error}</span>
        </div>
      )}
    </section>
  );
};
