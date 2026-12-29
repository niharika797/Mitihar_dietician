import React, { useState } from 'react';
import { Field } from '../../components/ui/bits';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';

/** Asks before rejecting, with room for a reason. */
export function RejectDialog({ title, about, busy, onReject, onClose }: {
  title: string; about: string; busy: boolean; onReject: (reason?: string) => void; onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  return (
    <Modal alert title={title} description={about} onClose={onClose}
      footer={<>
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button variant="destructive" busy={busy} onClick={() => onReject(reason.trim() || undefined)}>Reject</Button>
      </>}>
      <Field id="reject-reason" label="Reason (optional)">
        <input id="reject-reason" className="inp" value={reason} onChange={e => setReason(e.target.value)} />
      </Field>
    </Modal>
  );
}
