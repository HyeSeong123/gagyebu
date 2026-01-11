import db from './knex';
import bcrypt from 'bcrypt';

async function seed() {
  console.log('Seeding demo data...');

  const users = await db('users').select('id').limit(1);
  let userId: number;
    if (users.length === 0) {
    const hashed = await bcrypt.hash('password', 10);
    const [id] = await db('users').insert({ user_id: 'demo@example.com', password: hashed, full_name: 'Demo User' });
    userId = id as number;
    console.log('Inserted demo user with id', userId);
  } else {
    userId = users[0].id;
    console.log('User exists, id', userId);
  }

  // ... (나머지 시드 로직은 변경 없음)
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});