"""Every tunable number lives here, with the reason for it."""

MIN_MONTHS = 6            # complete calendar months WITH recorded expenses needed before any forecast is made
MAX_HISTORY_MONTHS = 36   # older months are ignored: habits change, and a bounded series keeps requests fast
RECENT_WINDOW = 3         # the latest month with data must be among the last 3 complete months, else the history is stale
MIN_TRAIN_MONTHS = 4      # a backtest prediction needs at least this many earlier months to learn from
RIDGE_MIN_MONTHS = 9      # the regression with several features is only tried when there is enough history for it
RIDGE_ALPHA = 1.0         # regularisation strength: keeps a model fitted on a dozen points from overreacting
