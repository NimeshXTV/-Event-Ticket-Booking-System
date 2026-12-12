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
| `19-light-catalog-covers.png` | Light theme catalog with the category cover photographs |
| `20-dark-login.png` to `24-dark-my-bookings.png` | Dark theme: sign-in, catalog, event details, booking review and My Bookings |
| `25-dark-admin.png`, `26-dark-admin-create-event.png` | Dark theme admin event management and create form |
| `27-dark-mobile-catalog.png` | Dark theme catalog at 390×844 |
| `28-light-image-credits.png`, `29-dark-image-credits.png` | Public image credits page in both themes |

## Dark theme and category cover screenshots (19–29)

Captured on 2026-12-12 from branch `feature/dark-mode`, with the same headless Chrome approach and sizes as above: 19 and 21–23 and 25–27 at `7a8f0af`; 20 (now showing the Image credits link), 24 (My Bookings with category photographs), 28 and 29 at `0949949`.

- **Isolated stack:** a second backend on port 8081 used its own new database (`eventbook_darkmode_demo`) and Redis database index 5, and served the production frontend build. The regular local database was not changed.
- **Demonstration data:** created through the API by a provisioned demo administrator: twelve fictional events, one per category with no image, one with its own image URL (*Acoustic Rooftop Sessions*), and one whose image URL is broken (*Open Mic Comedy*, which falls back to the Comedy photograph). A demo customer made two bookings and cancelled a third. The demo passwords were generated for the run and never stored.
- **Theme:** switched with the sun and moon button in the page itself.

## Cover images

**Default category photographs** (screenshots 19–29) are bundled with the frontend. They are credited on the application's public `/credits` page, and their sources, authors and licences are in [frontend/src/assets/covers/ATTRIBUTION.md](../../frontend/src/assets/covers/ATTRIBUTION.md).

**Administrator images:** the cover photos in screenshots 01–18, and the custom image in 19 and 21, come from [Unsplash](https://unsplash.com) and are used under the [Unsplash License](https://unsplash.com/license). The application only stores their URLs; the images are not part of this repository. Photo IDs: `1459749411175-04bf5292ceea`, `1470229722913-7c0e2dbbafd3`, `1503095396549-807759245b35`, `1505373877841-8d25f7d46678`, `1516450360452-9312f5e86fc7`, `1507676184212-d03ab07a01bf`, `1585699324551-f6c309eedeca`, `1556761175-5973dc0f32e7`.
