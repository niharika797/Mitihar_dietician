import React from 'react';
import { PasswordForm, ProfileInfo } from '../../components/account/AccountPanels';
import { MfaSetupPanel } from '../../components/account/MfaSetupPanel';
import { PageHead } from '../../components/layout/PageHead';

export function AdminSettings() {
  return (
    <>
      <PageHead title="Settings" sub="Your details, your password and two-step sign-in." />
      <div className="work"><div className="wide split">
        <div>
          <section><h2>Your details</h2><ProfileInfo /></section>
          <section style={{ marginTop: 34 }}><MfaSetupPanel /></section>
        </div>
        <section><h2>Password</h2><PasswordForm /></section>
      </div></div>
    </>
  );
}
