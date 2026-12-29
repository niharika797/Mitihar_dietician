import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import * as Dialog from '@radix-ui/react-dialog';
import { Command } from 'cmdk';
import { KeyRound, Search, User, type LucideIcon } from 'lucide-react';
import { useNavigate } from 'react-router';
import { doctorApi } from '../../../lib/doctorApi';
import { qk } from '../../../lib/queryKeys';

interface Entry { label: string; to: string; icon: LucideIcon }

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  role: 'doctor' | 'admin';
  pages: Entry[];
}

/** Search pages, and for a doctor their own patients. Ctrl+K opens it (see Shell). */
export function CommandPalette({ open, onClose, role, pages }: CommandPaletteProps) {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => { if (!open) setSearch(''); }, [open]);

  const { data: found } = useQuery({
    queryKey: qk.patients(1, debounced),
    queryFn: () => doctorApi.listPatients(1, debounced),
    enabled: open && role === 'doctor' && debounced.length > 1,
  });
  const patients: Entry[] = (debounced.length > 1 && found?.patients || []).map(p => ({
    label: `${p.name} (${p.email})`, to: `/doctor/patients/${p.id}`, icon: User,
  }));
  const codes: Entry[] = role === 'doctor' ? [{ label: 'Manage doctor codes', to: '/doctor/settings?tab=codes', icon: KeyRound }] : [];

  return (
    <Command.Dialog open={open} onOpenChange={o => { if (!o) onClose(); }} label="Search"
      overlayClassName="modal-back" contentClassName="modal palette">
      <Dialog.Title className="sr">Search</Dialog.Title>
      <Dialog.Description className="sr">Type, then choose a result with the arrow keys and Enter.</Dialog.Description>
      <div className="find">
        <Search aria-hidden />
        <Command.Input value={search} onValueChange={setSearch} className="inp"
          placeholder={role === 'doctor' ? 'Search patients and pages' : 'Search pages'} />
      </div>
      <Command.List>
        <Command.Empty>Nothing matches.</Command.Empty>
        {([['Pages', [...pages, ...codes]], ['Patients', patients]] as [string, Entry[]][]).map(([heading, entries]) => entries.length > 0 && (
          <Command.Group key={heading} heading={heading}>
            {entries.map(({ label, to, icon: Icon }) => (
              <Command.Item key={to + label} value={label} onSelect={() => { navigate(to); onClose(); }}>
                <Icon aria-hidden />{label}
              </Command.Item>
            ))}
          </Command.Group>
        ))}
      </Command.List>
    </Command.Dialog>
  );
}
