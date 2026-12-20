// Saving a transaction or a budget can make the server create an alert. This lets any page tell the
// sidebar's unread badge to refresh right away instead of waiting for its next poll.
const EVENT = "spendwise:notifications-changed";
export const notifyNotificationsChanged = () => window.dispatchEvent(new Event(EVENT));
export const onNotificationsChanged = (fn) => {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
};
