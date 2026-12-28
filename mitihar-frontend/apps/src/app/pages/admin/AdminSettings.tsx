import React from 'react';
import { PasswordForm, ProfileInfo } from '../../components/account/AccountPanels';
import { MfaSetupPanel } from '../../components/account/MfaSetupPanel';
import { Card } from '../../components/ui/Card';

export function AdminSettings() {
  return (
    <div className="p-6 max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold text-foreground tracking-tight">Settings</h1>
      <Card className="p-6">
        <h2 className="text-base font-medium text-foreground mb-5">Profile</h2>
        <ProfileInfo />
      </Card>
      <Card className="p-6">
        <h2 className="text-base font-medium text-foreground mb-5">Security</h2>
        <div className="max-w-md space-y-4"><PasswordForm /><MfaSetupPanel /></div>
      </Card>
    </div>
  );
}
