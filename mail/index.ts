import { feedback, feedbackInboxes, type Destinations } from "./feedback";
type IncomingMail = Pick<
  ForwardableEmailMessage,
  "to" | "forward" | "setReject"
>;

export default {
  fetch: feedback,
  async email(message: IncomingMail, env: Destinations) {
    const alias = env.ALIAS.toLowerCase();
    if (message.to.toLowerCase() !== alias) {
      message.setReject("Unknown feedback address.");
      return;
    }
    // Attempt both deliveries independently. Retrying a half-delivered
    // message would give the working inbox a duplicate.
    const results = await Promise.allSettled(
      feedbackInboxes(env).map(async (address) => message.forward(address)),
    );
    if (!results.some((result) => result.status === "fulfilled")) {
      throw new Error("No feedback destination accepted the message.");
    }
  },
};
