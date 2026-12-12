# EventBook screenshots

These are real screenshots of the running application, captured on 2026-12-12 from branch `chore/final-qa-documentation`. The application code was the same as at `ef21a85`.

## How they were captured

- **Setup:** the stack was started by following the [README](../../README.md) setup steps in a fresh clone. It used its own local database (`eventbook_demo`) and its own Redis database index, so earlier test data does not appear.
- **Browser:** headless Google Chrome 148, driven through the Chrome DevTools Protocol.
- **Sizes:**

  | Layout | Viewport | Captured at | Stored at |
  |---|---|---|---|
  | Desktop | 1440×900 | 2× scale | 1600 px wide |
  | Mobile | 390×844 | 3× scale | 585 px wide |

- **Demonstration data:** the provisioned demo administrator created the eight events through the admin form (screenshot 10 shows the first one). The demo customer account was then registered through `POST /api/auth/register`, and its bookings were made through the booking dialog in the UI.
  - Indie Night Sessions has a capacity of 2, and both seats were booked to show the sold-out state.
  - The Stand-up Saturday booking was cancelled to show a cancelled booking.
- **Names and venues:** both are fictional.

## Screenshots

| File | Shows |
|---|---|
| `01-login.png`, `02-register.png` | Sign-in and registration |
| `03-customer-home.png` | Signed-in home page |
| `04-event-catalog.png` | Upcoming events catalog with search filters |
| `05-event-search.png` | Search results: category Music, maximum price ₹1,500 |
| `06-event-details.png` | Event details |
| `07-booking-review.png`, `08-booking-confirmed.png` | Booking review dialog (2 tickets) and confirmation |
| `09-sold-out-event.png` | Sold-out event with a disabled booking button |
| `10-admin-create-event.png`, `12-admin-edit-event.png` | Admin create and edit forms. The edit form was cancelled without saving |
| `11-admin-dashboard.png` | Admin event management |
| `13-cancel-booking-dialog.png`, `14-my-bookings.png` | Cancellation dialog, and My Bookings with confirmed and cancelled bookings |
| `15-mobile-catalog.png` to `18-mobile-my-bookings.png` | Mobile catalog, event card, navigation menu and My Bookings |

## Cover images

The cover photos come from [Unsplash](https://unsplash.com) and are used under the [Unsplash License](https://unsplash.com/license). The application only stores their URLs; the images are not part of this repository. Photo IDs: `1459749411175-04bf5292ceea`, `1470229722913-7c0e2dbbafd3`, `1503095396549-807759245b35`, `1505373877841-8d25f7d46678`, `1516450360452-9312f5e86fc7`, `1507676184212-d03ab07a01bf`, `1585699324551-f6c309eedeca`, `1556761175-5973dc0f32e7`.
