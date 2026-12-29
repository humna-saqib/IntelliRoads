"""Routes and load limits for cars that a person adds (Add cars panel and Compare tab)."""

# Limits for manual additions. LOAD_CAP counts vehicles running plus vehicles waiting or scheduled to
# enter. Each value is the highest tested load where the DDQN beat fixed time on every seed when topping
# up with that type: 200 for cars (motorcycles were tested at 200 only), 160 for buses (at 200 buses the
# DDQN won 2 of 10 seeds). Mixes of types were not measured.
LOAD_CAPS = {"passenger": 200, "motorcycle": 200, "bus": 160}

ROUTES = [
    "route_top_east", "route_top_west",
    "route_bottom_east", "route_bottom_west",
    "route_left_south", "route_left_north",
    "route_right_south", "route_right_north",
]
