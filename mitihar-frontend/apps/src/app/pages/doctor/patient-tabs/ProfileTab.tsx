import React from 'react';
import { toast } from 'sonner';
import { Copy } from 'lucide-react';
import { PatientSummary } from '../../../../lib/doctorApi';
import { DietMark } from '../../../components/ui/bits';
import { Button } from '../../../components/ui/Button';
import { accessDays, activityLabel, ageFrom, cap, dateLabel, kcal, plural } from '../../../lib/labels';

const none = (text = 'Not given') => <span className="muted">{text}</span>;

function Facts({ title, rows }: { title: string; rows: [string, React.ReactNode][] }) {
  return (
    <section>
      <h2>{title}</h2>
      <dl className="kv">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? none()}</dd></div>)}</dl>
    </section>
  );
}

export function ProfileTab({ patient: p }: { patient: PatientSummary }) {
  const age = ageFrom(p.date_of_birth);
  const days = accessDays(p);
  const copyId = () => navigator.clipboard.writeText(p.token_1!)
    .then(() => toast.success('Patient ID copied'))
    .catch(() => toast.error('Could not copy. Select the ID and copy it yourself.'));

  return (
    <div className="split">
      <Facts title="Health" rows={[
        ['Food allergies', p.food_allergies.length ? cap(p.food_allergies.join(', ')) : none('None reported')],
        ['Main condition', p.health_condition || none('None reported')],
        ['Medical conditions', p.medical_conditions.length ? cap(p.medical_conditions.join(', ')) : none('None reported')],
        ['Goals', p.health_goals.length ? cap(p.health_goals.join(', ')) : none()],
        ['Diet', p.diet_type ? <DietMark diet={p.diet_type} /> : null],
        ['Activity', activityLabel(p.activity_level) || null],
      ]} />
      <Facts title="Body and energy" rows={[
        ['Height', p.height_cm ? `${p.height_cm} cm` : null],
        ['Weight', p.weight_kg ? `${p.weight_kg} kg` : null],
        ['Target weight', p.target_weight_kg ? `${p.target_weight_kg} kg` : null],
        ['BMI', p.bmi?.toFixed(1)],
        ['Energy at rest (BMR)', p.bmr != null ? `${kcal(p.bmr)} kcal a day` : null],
        ['Energy used (TDEE)', p.tdee != null ? `${kcal(p.tdee)} kcal a day` : null],
        ['Daily target', p.daily_calorie_target ? `${kcal(p.daily_calorie_target)} kcal` : null],
      ]} />
      <Facts title="Personal details" rows={[
        ['Name', p.name],
        ['Age', age !== null ? plural(age, 'year') : null],
        ['Date of birth', dateLabel(p.date_of_birth) || null],
        ['Gender', p.gender ? cap(p.gender.toLowerCase()) : null],
        ['Email', p.email],
      ]} />
      <Facts title="Access" rows={[
        ['Access to the app', days === null ? 'Not started' : days <= 0 ? 'Ended' : `${plural(days, 'day')} left`],
        ['Ends on', dateLabel(p.token_1_expiry) || none('No date')],
        ['Joined', p.user_type === 'doctor_assigned' ? 'With your doctor code' : 'On their own'],
        ['Meals a day', p.meals_per_day],
        ['Patient ID', p.token_1
          ? <span className="inline" style={{ alignItems: 'center', justifyContent: 'end' }}><span className="code">{p.token_1}</span><Button size="sm" onClick={copyId}><Copy aria-hidden />Copy</Button></span>
          : none('None yet')],
      ]} />
    </div>
  );
}
