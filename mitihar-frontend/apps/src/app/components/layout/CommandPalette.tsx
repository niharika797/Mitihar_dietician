import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Command } from 'cmdk';
import { Search, Users, ChefHat, LayoutDashboard, Bell, Settings, CreditCard } from 'lucide-react';
import { useNavigate } from 'react-router';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { doctorApi } from '../../../lib/doctorApi';
import { qk } from '../../../lib/queryKeys';
import { useEscape } from '../../hooks/useEscape';
import { EASE_STANDARD } from '../../lib/motion-tokens';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  role: 'doctor' | 'admin';
}

const doctorCommands = [
  { group: 'Navigation', icon: <LayoutDashboard size={15} />, label: 'Overview', to: '/doctor/overview' },
  { group: 'Navigation', icon: <Users size={15} />, label: 'Patients', to: '/doctor/patients' },
  { group: 'Navigation', icon: <Bell size={15} />, label: 'Requests', to: '/doctor/requests' },
  { group: 'Navigation', icon: <ChefHat size={15} />, label: 'Recipes', to: '/doctor/recipes' },
  { group: 'Navigation', icon: <Settings size={15} />, label: 'Settings', to: '/doctor/settings' },
  { group: 'Actions', icon: <Bell size={15} />, label: 'View Pending Requests', to: '/doctor/requests' },
  { group: 'Actions', icon: <CreditCard size={15} />, label: 'Manage Subscription Codes', to: '/doctor/settings' },
];

const adminCommands = [
  { group: 'Navigation', icon: <LayoutDashboard size={15} />, label: 'Admin Overview', to: '/admin/overview' },
  { group: 'Navigation', icon: <Users size={15} />, label: 'Doctors', to: '/admin/doctors' },
  { group: 'Navigation', icon: <Users size={15} />, label: 'Patients', to: '/admin/patients' },
  { group: 'Navigation', icon: <ChefHat size={15} />, label: 'Food Database', to: '/admin/food-database' },
  { group: 'Navigation', icon: <CreditCard size={15} />, label: 'Codes & Billing', to: '/admin/billing' },
];

export function CommandPalette({ open, onClose, role }: CommandPaletteProps) {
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
  const patients = (debounced.length > 1 && found?.patients || []).map(p => ({
    group: 'Patients', icon: <Users size={15} />, label: `${p.name} (${p.email})`, to: `/doctor/patients/${p.id}`,
  }));
  const commands = role === 'doctor' ? [...doctorCommands, ...patients] : adminCommands;
  const prefersReducedMotion = useReducedMotion();

  useEscape(onClose, open); // the shell handles Ctrl+K

  const groups = open ? [...new Set(commands.map(c => c.group))] : [];

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-[20vh]">
          <motion.div
            className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            onClick={onClose}
            role="button"
            aria-label="Close command palette"
            tabIndex={0}
            initial={prefersReducedMotion ? undefined : { opacity: 0 }}
            animate={prefersReducedMotion ? undefined : { opacity: 1 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0 }}
            transition={{ duration: 0.15 }}
          />
          <motion.div
            className="relative w-full max-w-lg mx-4"
            initial={prefersReducedMotion ? undefined : { opacity: 0, transform: 'translateY(-4px) scale(0.98)' }}
            animate={prefersReducedMotion ? undefined : { opacity: 1, transform: 'translateY(0px) scale(1)' }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, transform: 'translateY(-4px) scale(0.98)' }}
            transition={{ duration: 0.15, ease: EASE_STANDARD }}
          >
        <Command
          className="bg-card rounded-xl border border-border shadow-[var(--shadow-modal)] overflow-hidden"
          shouldFilter
        >
          <div className="flex items-center gap-3 px-4 border-b border-border">
            <Search size={16} className="text-muted-foreground flex-shrink-0" />
            <Command.Input
              autoFocus
              value={search}
              onValueChange={setSearch}
              aria-label={role === 'doctor' ? 'Search patients, pages and actions' : 'Search pages'}
              placeholder={role === 'doctor' ? 'Search patients, pages, actions...' : 'Search pages...'}
              className="flex-1 h-12 bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none"
            />
            <kbd className="flex items-center gap-0.5 rounded border border-border bg-input-background px-1.5 text-[10px] text-muted-foreground">
              ESC
            </kbd>
          </div>

          <Command.List className="max-h-72 overflow-y-auto py-2">
            <Command.Empty className="py-8 text-center text-sm text-muted-foreground">
              No results found.
            </Command.Empty>

            {groups.map(group => (
              <Command.Group key={group} heading={group}
                className="[&_[cmdk-group-heading]]:px-4 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-muted-foreground"
              >
                {commands.filter(c => c.group === group).map(cmd => (
                  <Command.Item
                    key={cmd.label}
                    value={cmd.label}
                    onSelect={() => { navigate(cmd.to); onClose(); }}
                    className="flex items-center gap-3 px-4 py-2.5 text-sm text-secondary-foreground cursor-pointer data-[selected=true]:bg-brand-50 data-[selected=true]:text-primary transition-colors"
                  >
                    <span className="text-muted-foreground data-[selected=true]:text-primary">{cmd.icon}</span>
                    {cmd.label}
                  </Command.Item>
                ))}
              </Command.Group>
            ))}
          </Command.List>
        </Command>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
