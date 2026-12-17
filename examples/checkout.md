**One point changes who decides.** Two customers place the same order. Their risk scores are 69 and 70. Which order needs a person to approve it?

<!-- diagram: Which order needs review? -->
```mermaid
flowchart LR
  A["Order A · 69"] --> Test{"Score below 70?"}
  B["Order B · 70"] --> Test
  Test -->|Yes| Pay["Start payment"]
  Test -->|No| Review["Fraud review"]
  Review -->|Approved| Pay
  class A teal
  class B,Review orange
  %% @legend teal Automatic
  %% @legend orange Needs approval
```

The example in **Order Platform → Order Engine** uses a strict less-than test. Order A goes straight to payment. Order B lands exactly on the cutoff, so it needs approval.

**Try changing the rule.** If the test were “70 or below”, which order would take a different path?
