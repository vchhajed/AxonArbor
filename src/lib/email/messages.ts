/** Wording of the account emails, word for word from "Axon Arbor – Automatic Emails for Review" (Mails 1 and 2 as revised by Richa, 16 Dec). */

const SIGN_OFF = "The Axon Arbor team";
/** Letters only, so a form can't be used to send someone a link or other text. */
const firstName = (name: string) => {
  const first = name.trim().split(" ")[0];
  return /^[\p{L}'’-]{1,40}$/u.test(first) ? first : "there";
};
const lines = (...parts: string[]) => parts.join("\n\n");

export function companyRequestReceived(name: string, confirmUrl: string) {
  return {
    // Wording from Richa (16 Dec): keep it word for word.
    subject: "We've received your registration",
    text: lines(
      `Hi ${firstName(name)},`,
      [
        "Thank you for registering your organization with Axon Arbor. We are excited to have you with us. Axon Arbor is India's first and only platform that helps you save time, effort and resources by",
        "• Recommending you experienced facilitators/ trainers/coaches/ consultants as per your need",
        "• In your area",
        "• As per your budget",
      ].join("\n"),
      "Thereby, saving you 70% of your admin costs spent towards sourcing, vetting, and empaneling different vendors.",
      "Our team will get back to you once the review is complete and your log in details are ready.",
      `Please confirm your email address here: ${confirmUrl}`,
      "This link is valid for 7 days. If you did not register, you can ignore this email.",
      SIGN_OFF,
    ),
  };
}

export function companyWelcome(name: string, company: string, signInUrl: string, manager: string | null) {
  return {
    subject: "Welcome to Axon Arbor",
    text: lines(
      `Hi ${firstName(name)},`,
      // Wording from Richa (16 Dec): keep it word for word.
      `Good news! ${company} has its own page active on www.axonarbor.in. We are excited to write the next chapter in L&D innovation with you!`,
      `You can now sign in to your account: ${signInUrl}`,
      ...(manager ? [`Your account manager is ${manager}. They will be your main contact for any help or questions.`] : []),
      SIGN_OFF,
    ),
  };
}

export function consultantWelcome(name: string, accountUrl: string) {
  return {
    subject: "Welcome to Axon Arbor",
    text: lines(
      `Hi ${firstName(name)},`,
      "Thank you for joining the Axon Arbor network.",
      `Please complete your profile and submit it for review using this link: ${accountUrl}`,
      "Our team will review your profile before making it live. Your name, photo, and contact details will remain private until then.",
      SIGN_OFF,
    ),
  };
}

/** For anyone added by the team: they choose their own password from the link. */
export function invitedWelcome(name: string, setPasswordUrl: string) {
  return {
    subject: "Welcome to Axon Arbor",
    text: lines(
      `Hi ${firstName(name)},`,
      "Your Axon Arbor account has been created.",
      `Please use the link below to set your password and get started: ${setPasswordUrl}`,
      "This link is valid for 30 days.",
      SIGN_OFF,
    ),
  };
}

/** For a consultant the team added, sent when Axon Arbor makes their profile live (Richa, 18 Dec). */
export function pageLive(name: string, pageUrl: string, setPasswordUrl: string) {
  return {
    subject: "Your Axon Arbor page is live",
    text: lines(
      `Hi ${firstName(name)},`,
      "Thank you for being part of the Axon Arbor journey. Congratulations: your consultant page is now live.",
      `You can see it here and share it with your own clients: ${pageUrl}`,
      `Please set your password using this link, then sign in to check the details we have added for you: ${setPasswordUrl}`,
      "If anything needs changing, you can edit your profile yourself. Our team will review the change before it goes live. This link is valid for 30 days.",
      SIGN_OFF,
    ),
  };
}

export function passwordReset(setPasswordUrl: string) {
  return {
    subject: "Reset your Axon Arbor password",
    text: lines(
      "Hello,",
      "We received a request to reset your password.",
      `You can set a new password using this link: ${setPasswordUrl}`,
      "This link can be used only once and is valid for one hour.",
      "If you did not request a password reset, you can ignore this email. Your current password will remain unchanged.",
      SIGN_OFF,
    ),
  };
}

export function enquiryReceived(name: string) {
  return {
    subject: "We've received your message",
    text: lines(
      `Hi ${firstName(name)},`,
      "Thank you for contacting Axon Arbor.",
      "We have received your message. Someone from our team will get back to you shortly.",
      SIGN_OFF,
    ),
  };
}

/** To the company, when it posts a request. */
export function requestPosted(name: string, topic: string, suggestions: number, accountUrl: string) {
  return {
    subject: "We've received your request",
    text: lines(
      `Hi ${firstName(name)},`,
      `Thank you for submitting your request: "${topic}".`,
      suggestions
        ? `We have found ${suggestions} ${suggestions === 1 ? "consultant" : "consultants"} from our network who match your requirement. You can check their details in your account: ${accountUrl}`
        : `We are looking for the right consultant through our wider network. We will update you once we find a suitable person: ${accountUrl}`,
      "Your account manager will review the options and contact you to recommend the best consultant.",
      SIGN_OFF,
    ),
  };
}

/** To the company, when Axon Arbor recommends a consultant. */
export function requestRecommended(name: string, topic: string, accountUrl: string) {
  return {
    subject: "Our recommendation for your request",
    text: lines(
      `Hi ${firstName(name)},`,
      `We have recommended a consultant for your request: "${topic}".`,
      `You can check the recommendation in your account: ${accountUrl}`,
      "Your account manager will contact you to arrange an introduction.",
      SIGN_OFF,
    ),
  };
}

/** To the company, when its account manager writes or changes the note on a request. */
export function requestNote(name: string, topic: string, note: string, accountUrl: string) {
  return {
    subject: "An update on your request",
    text: lines(`Hi ${firstName(name)},`, `A note from your account manager about “${topic}”:\n${note}`, `You can see the request in your account: ${accountUrl}`, SIGN_OFF),
  };
}

/** To the Axon Arbor team, for every new request. */
export function newRequestAlert(company: string, topic: string, suggestions: number, adminUrl: string) {
  return {
    subject: `New request from ${company.slice(0, 80)}`,
    text: lines(
      `${company} has posted a new request: "${topic}".`,
      suggestions
        ? `${suggestions} ${suggestions === 1 ? "consultant has" : "consultants have"} been suggested for this request.`
        : "No matching consultant was found in the current network. Your team needs to find a suitable consultant.",
      `You can review the request here: ${adminUrl}`,
    ),
  };
}
