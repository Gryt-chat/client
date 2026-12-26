import { conversationTitle, type DirectConversation } from "@gryt/core";

function listed(names: string[]): string {
  if (names.length === 1) return names[0];
  if (names.length <= 3) return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} others`;
}

/** What leaving does to the DMs there, or null with no messages. The server deletes a conversation nobody is left in. */
export function leaveDmsLine(conversations: DirectConversation[]): string | null {
  const names = conversations.filter((c) => c.last_message_at).map(conversationTitle);
  if (names.length === 0) return null;
  return `You won\u2019t see your messages with ${listed(names)} until you join again. If everyone in a conversation leaves, its messages are deleted.`;
}
