# Asset tracking

Company equipment that employees take to events and bring back, and the record of where each piece is.

## Language

**Item**:
One physical unit of equipment with its own barcode (`AST-000123`). Two identical cameras are two **Items**.
_Avoid_: asset (in code), product, unit

**Category**:
A kind of **Item**, such as Camera or Battery.
_Avoid_: type, group

**Trip**:
One employee taking a set of **Items** to one destination, with a due date. Open until every one of its **Items** is **Returned**. An employee has at most one open **Trip**, and it runs in order: **Check out**, **Verify**, **Return**.
_Avoid_: booking, loan, checkout (as a noun)

**Check out**:
Starting a **Trip**: the employee scans the **Items** they take. Only **Available** **Items** can be checked out. Refused while the employee still has an open **Trip**. Until its first **Verify**, forgotten **Items** can be added to the open **Trip**, under the same rules.
_Avoid_: borrow, issue

**Verify**:
At the event, the employee scans the **Items** of a **Trip** they still have. Every unscanned **Item** becomes **Missing**; a **Missing** **Item** that is scanned again is restored.
_Avoid_: audit, stocktake

**Return**:
Back at the office, scanning an **Item** ends its part in the **Trip** and makes it **Available** again, recording its condition.
_Avoid_: check-in (the stored **Movement** type is still `checkin`)

**Write-off**:
After the employee has paid compensation for a **Missing** **Item**, an inventory manager or admin writes it off: it becomes **Lost**, leaves its **Trip** (closing it if nothing else is out), and the employee can **Check out** again. The note records what was paid.
_Avoid_: delete, retire

**Movement**:
One entry in the append-only history of an **Item**: who, when, where, and which of **Check out**, **Verify**, **Missing**, **Return** or **Write-off** happened.
_Avoid_: log entry, event, transaction

### Item status

**Available**:
In the office and free to **Check out**.

**Checked out**:
On an open **Trip** and seen at the last **Verify**, if any.

**Missing**:
Not seen at the last **Verify**, or reported as not brought back at the end of **Return**. Still belongs to its **Trip** until **Returned** or written off (**Write-off**); until then the employee can't **Check out** again.
_Avoid_: lost

**Lost**:
Written off after compensation was paid (**Write-off**). On no **Trip**, and can't be checked out.

## Accounts

**Restricted**:
An employee a manager has blocked from **Check out** (and from adding Items), for example until they pay compensation for a **Lost** **Item**. They can still sign in to **Verify** and **Return**. A manager lifts it.
_Avoid_: banned, blocked

**Deactivated**:
An account that can't sign in, used instead of deleting it so its **Trips** and history stay. A manager deactivates employees, an admin also managers. It can be reactivated (a sign-in from before, under 12 hours old, then works again).
_Avoid_: deleted

**Deleted** (Item):
An **Item** a manager or admin removed from use (broken, sold): it is gone from Items, Stock and the dashboard, and its barcode no longer checks out. Its row and history stay. Only an Available or written-off **Item**; one that is out must be Returned or written off first.
_Avoid_: retired, archived

**Deleted** (account):
An account an admin removed for good from the app: it can't sign in, it is gone from People, and its email can be used for a new account. Its row, **Trips** and history stay in the database, under its name. Not possible while the person has an open **Trip**. Use **Deactivated** when it may come back.
_Avoid_: removed, erased
