// Replace before go-live with the address of Graylyn's Memberships page, where the registration form is.
export const REGISTRATION_URL = "https://REPLACE-WITH-MEMBERSHIPS-PAGE";

export const graylynLinks = {
  waitlist: "https://docs.google.com/forms/d/e/1FAIpQLSewcRa3YRy9OguZxl4M9d5qO9P4nD5Lp969AEncUypnYyUztQ/viewform",
  calendar: "https://calendar.google.com/calendar/embed?mode=AGENDA&ctz=America%2FNew_York&src=c29jaWFsQGdyYXlseW5nYXRvcnMuY29t",
  handbook: "https://docs.google.com/document/d/119MSgz3XEtsA79mumT3RPHm6h_Pm9WNYbIvlAyd7mN4/edit",
  teamSignup: "https://clubhouse.swimmingly.app/clubs/register/72afd73c-aae7-11ec-8600-c2b3e1fb23ce",
  teamNewParents: "https://support.swimmingly.app/new-parent-register",
  teamReturningParents: "https://support.swimmingly.app/returning-parent-register",
  bylaws: "https://drive.google.com/file/d/1mxrAeabthtrfRuGI4c9dMXvTihm0c11k/view",
  gear: "https://teamlocker.squadlocker.com/#/lockers/graylyn-gators-spirit-wear-shop",
  photos: "https://www.facebook.com/GraylynCrestIIISwimClub/photos",
  instagram: "https://www.instagram.com/graylyncrestswimclub/",
} as const;

export const graylynContact = {
  general: "info@graylyngators.com",
  social: "social@graylyngators.com",
  fundraising: "fundraisinggraylyncrestpool@gmail.com",
  swimTeam: "graylynswimteam@gmail.com",
  lessonsPhone: "302-252-8821",
  street: "2002 Marsh Road, Wilmington, DE 19810",
  mailing: "P.O. Box 7132, Wilmington, DE 19803",
} as const;

export const clubPages = {
  membership: { label: "Join the club", description: "2027 registration, the waitlist, and membership FAQs" },
  visit: { label: "Hours & events", description: "Pool hours, social events, and the club calendar" },
  lessons: { label: "Swim lessons & Masters", description: "Learn to swim or sharpen your technique" },
  team: { label: "Graylyn Gators", description: "Swim team registration, practice, and volunteering" },
  club: { label: "About & pool rules", description: "Club leadership, pool rules, bylaws, and FAQs" },
  contact: { label: "Contact & parties", description: "Find the right person or ask about booking a party" },
  community: { label: "Gear & photos", description: "Shop Gator gear and see what’s happening around the club" },
} as const;
export type ClubPage = keyof typeof clubPages;
export const clubPageKeys = Object.keys(clubPages) as ClubPage[];

export const lessons = [
  ["Parent & tot", "6 months–3 years", "A parent gets in the pool with their little swimmer for water play and first skills."],
  ["Preschool swim", "3–5 years", "Floating, kicking, and early arm movements for kids becoming comfortable on their own."],
  ["Beginner", "Ages 5+", "Water safety, floating, kicking, and an introduction to strokes."],
  ["Intermediate", "Comfortable in the water", "Build endurance and improve breathing, freestyle, and backstroke."],
  ["Competitive", "Strong swimmers", "Work on all four strokes, plus starts and turns."],
  ["Elite", "Experienced competitors", "Individual technique, turns, breath control, and race strategy."],
  ["Private", "One-on-one", "Individual instruction for a specific skill, more confidence, or a quicker progression."],
  ["Adult lessons", "All experience levels", "Learn from scratch or improve your technique at your own pace."],
] as const;

export const poolRules = [
  ["On the deck and in the pool", [
    "Check in before swimming. Guests sign in with their host member, who must stay with them.",
    "Follow lifeguard directions. An adult must accompany children age 12 or younger.",
    "Wear swimwear and walk on the deck. Skip swimming if you’re ill or have an open wound.",
    "Life jackets are allowed only in shallow water with an adult. Other flotation aids, including arm floats and puddle jumpers, are prohibited.",
    "Dive only from a board. Never catch a child jumping from a board.",
    "Keep off other swimmers’ shoulders and stay off the basketball rim.",
    "Keep food and drinks off the deck and out of the water. Leave glass, alcohol, pets, smoking, and vaping outside the club.",
    "Members are responsible for their household and guests. Serious or repeated violations can lead to suspension or loss of membership.",
  ]],
  ["Diving boards", [
    "One diver at a time. Wait on the deck until the previous diver reaches the ladder.",
    "Bounce only once and jump straight off the end, never off the sides. Swim straight to the ladder after entering the water.",
    "Keep life jackets and other flotation devices off the boards. Adults may not catch children from the board.",
  ]],
  ["Baby pool", [
    "Stay with your child throughout the visit. The baby pool has no lifeguard.",
    "Use swim diapers for children who are still toilet training.",
    "No running or rough play. Small toys are welcome, but leave oversized inflatables and water guns out.",
    "Keep food and drinks out of the water.",
  ]],
  ["Deep-end swim test", [
    "Swimmers age 15 or younger must pass the test before using the deep end or diving boards.",
    "Swim one pool length and tread water for 30 seconds. Both parts are required.",
    "A lifeguard provides a wristband after a pass. Ask a guard if you want to try again.",
  ]],
] as const;

export const board = [
  ["President", "Kevin Postlewait"], ["Vice president", "Open"], ["Treasurer", "Tony Ryan"], ["Secretary", "Jeanna Labik"],
  ["Social events", "Andrea Tyson"], ["Membership & fundraising", "Amy Powlison and Courtney Sink"], ["Operations", "Open"],
  ["Facilities & engineering", "Bill Day, Fran Iacono, and Dave McNulty"], ["Snack Shack", "Open"],
  ["Members at large", "Danette Conley and Betsy Mullan"],
] as const;
