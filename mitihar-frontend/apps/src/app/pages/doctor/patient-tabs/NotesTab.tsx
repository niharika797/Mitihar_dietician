import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { doctorApi } from '../../../../lib/doctorApi';
import { qk } from '../../../../lib/queryKeys';
import { Field, Loading, Problem, Segmented } from '../../../components/ui/bits';
import { Button } from '../../../components/ui/Button';
import { cap, dateLabel, firstName } from '../../../lib/labels';

const TYPES = [['general', 'General'], ['dietary', 'Diet'], ['medical', 'Medical'], ['progress', 'Progress']] as const;
type NoteType = typeof TYPES[number][0];

export function NotesTab({ patientId, patientName }: { patientId: number; patientName: string }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [type, setType] = useState<NoteType>('general');

  const { data: notes = [], isLoading, isError, refetch } = useQuery({
    queryKey: qk.patientNotes(patientId),
    queryFn: () => doctorApi.getPatientNotes(patientId),
  });
  const add = useMutation({
    mutationFn: () => doctorApi.addPatientNote(patientId, text.trim(), type),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: qk.patientNotes(patientId) });
      setText('');
      setType('general');
      toast.success('Note added');
    },
    onError: () => toast.error('The note was not added. Please try again.'),
  });

  return (
    <div className="split">
      <section>
        <h2>New note</h2>
        <form className="form" style={{ marginTop: 12 }} onSubmit={e => { e.preventDefault(); add.mutate(); }}>
          <Segmented label="Type of note" options={TYPES} value={type} onChange={setType} />
          <Field id="new-note" label="Note" hint={`Only you can read your notes. ${firstName(patientName)} does not see them.`}>
            <textarea id="new-note" className="inp" rows={5} value={text} onChange={e => setText(e.target.value)} />
          </Field>
          <div><Button type="submit" variant="primary" busy={add.isPending} disabled={!text.trim()}>Add note</Button></div>
        </form>
      </section>
      <section>
        <h2>Earlier notes</h2>
        {isLoading ? <Loading what="Loading notes" />
          : isError ? <Problem onRetry={refetch}>Could not load the notes</Problem>
          : notes.length === 0 ? <p className="empty">No notes yet.</p>
          : (
            <ul className="lines">
              {notes.map(n => (
                <li key={n.id} style={{ padding: '14px 0' }}>
                  <p className="muted">{TYPES.find(([t]) => t === n.note_type)?.[1] ?? cap(n.note_type)}, {dateLabel(n.created_at)}</p>
                  <p className="said">{n.content}</p>
                </li>
              ))}
            </ul>
          )}
      </section>
    </div>
  );
}
