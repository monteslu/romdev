/* Edit these first. Keep the internal IDs and rebuild after each change. */
#define GAME_TITLE "STAR FERRY"
#define PICKUP_NAME "STARS"   /* up to six uppercase letters */
#define PICKUP_GOAL 5
#define RETURN_HOME 1
int pickup_goal_must_be_1_to_5[(PICKUP_GOAL>=1 && PICKUP_GOAL<=5) ? 1 : -1];
#define LIVES 3
#define SPEED 3
#define JUMP 10
#define DECK 168
#define START_X 24

/* Left edges, widths and star positions in pixels. */
int ledge[5]={0,80,140,200,260};
int span[5]={60,40,40,40,60};
int star_x[5]={54,90,114,174,234};
int star_y[5]={112,155,112,112,112};
