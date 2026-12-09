// Super admin: a hidden ADMIN-role login.
//
// It is a normal Staff row with role = ADMIN, so it inherits EVERY admin
// capability automatically (no permission check is special-cased for it).
// What makes it "super" is only that it is hidden:
//   - excluded from the staff records list (listStaff)
//   - excluded from the active-admin safety count (activeAdminCount), so it is
//     never counted as a club's last visible admin
//
// Identified by this reserved email. Keep it in one place so the app and any
// seed script agree on which row to hide.
export const SUPER_ADMIN_EMAIL = "superadmin@venderly.us";
