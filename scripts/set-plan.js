// Set someone's plan by hand until billing is connected.
// Usage: npm run plan -- someone@example.com studio      (starter | studio | plus)
//        npm run plan -- someone@example.com             (shows their current plan)
const db = require('../server/db');
const { planById, planOf, usage } = require('../server/plans');

const [email, planName] = process.argv.slice(2);
if (!email) {
  console.log('Usage: npm run plan -- <email> [starter|studio|plus]');
  process.exit(1);
}
const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase());
if (!user) {
  console.error(`No account with the email ${email}.`);
  process.exit(1);
}
if (planName) {
  const plan = planById(planName);
  if (!plan) {
    console.error('Plan must be one of: starter, studio, plus');
    process.exit(1);
  }
  db.prepare('UPDATE users SET plan = ? WHERE id = ?').run(plan.id, user.id);
  user.plan = plan.id;
}
const u = usage(user);
console.log(`${user.name} <${user.email}> is on ${planOf(user).name}: ${u.active_projects} active project(s), up to ${u.plan.projects} projects and ${u.plan.members} people per project.`);
