import { answerFolderPick, requestFolderPick } from './folderPick';

test('the requester receives the chosen folder', async () => {
  const request = requestFolderPick();
  answerFolderPick('station');
  await expect(request).resolves.toBe('station');
});

test('choosing the Inbox (null) is different from cancelling (undefined)', async () => {
  const inbox = requestFolderPick();
  answerFolderPick(null);
  await expect(inbox).resolves.toBeNull();
  const cancelled = requestFolderPick();
  answerFolderPick(undefined);
  await expect(cancelled).resolves.toBeUndefined();
});

test('only the first answer counts (e.g. choosing, then the screen closing)', async () => {
  const request = requestFolderPick();
  answerFolderPick('station');
  answerFolderPick(undefined);
  await expect(request).resolves.toBe('station');
});

test('a new request cancels an unanswered older one, so no answer goes to the wrong screen', async () => {
  const older = requestFolderPick();
  const newer = requestFolderPick();
  answerFolderPick('food');
  await expect(older).resolves.toBeUndefined();
  await expect(newer).resolves.toBe('food');
});
