import Portal from './portal';
import {getChatGPTUser} from './chatgpt-auth';

export const dynamic = 'force-dynamic';

export default async function Home() {
  let u = null;
  try {
    u = await getChatGPTUser();
  } catch (e) {
    console.error('Auth check failed during SSR:', e);
  }
  return <Portal signedIn={!!u} />;
}