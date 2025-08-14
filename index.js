const express = require("express");
const app = express();
app.use(express.json());

const {open} = require("sqlite");
const sqlite3 = require("sqlite3");

const path = require("path");

const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");

const dbPathname = path.join(__dirname,"twitterClone.db");
let db = null;

const initialize = async ()=>{
    try{
        db = await open({
            filename : dbPathname,
            driver : sqlite3.Database
        });

        app.listen(2000,()=>{
            console.log("Server running at http://localhost:2000/");
        })
    }
    catch(e){
        console.log(`DB Error : ${e.message}`);
        process.exit(1);
    }
}

initialize();

app.post("/register/",async (request,response)=>{
    const{
        username,
        password,
        name,
        gender
    } = request.body;

    const getQuery = `SELECT * FROM user WHERE username = ?;`;
    const dbGetQuery = await db.get(getQuery,[username]);
    if(dbGetQuery!==undefined){
        response.status(400);
        response.send("User already exists");
    }
    else{
        if(password.length<6){
            response.status(400);
            response.send("Password is too short");
        }
        else{
            const hashedPassword = await bcrypt.hash(password,10);
            const insertQuery = `
            INSERT INTO user(name,username,password,gender)
            VALUES(?,?,?,?);
            `;

            const insertIntoDb = await db.run(insertQuery,[name,username,hashedPassword,gender]);
            response.status(200);
            response.send("User created successfully");
        }
    }
});


app.post("/login/",async (request,response)=>{
    const {
        username,
        password 
    } = request.body;

    const checkQuery = `SELECT * FROM user WHERE username = ?;`;
    const dbCheck = await db.get(checkQuery,[username]);
    if(dbCheck===undefined){
        response.status(400);
        response.send("Invalid user");
    }
    else{
        const isPasswordMatched = bcrypt.compare(password,dbCheck.password);
        if(!isPasswordMatched){
            response.status(400);
            response.send("Invalid password");
        }
        else{
            const payload = {
                user_id : dbCheck.user_id,
                username : username
            }
            const jwtToken = jwt.sign(payload,"MY_SECRET_TOKEN");
            response.status(200);
            response.send(jwtToken);
        }
    }
});


app.get("/users/",async (request,response)=>{
    const query = `SELECT * FROM user;`;
    const dbQuery = await db.all(query);
    if(dbQuery.length===0){
        response.status(400);
        response.send("No user found");
    }
    else{
        response.status(200);
        response.send(dbQuery);
    }
});


const authenticateUser = async (request,response,next)=>{
    const authHeader = request.headers["authorization"];
    let jwtToken;
    if(authHeader!==undefined){
        jwtToken = authHeader.split(" ")[1];
    }
    if(jwtToken===undefined){
        response.status(401);
        response.send("Invalid access token");
    }
    else{
        await jwt.verify(jwtToken,"MY_SECRET_TOKEN", (error,payload)=>{
            if(error){
                response.status(400);
                response.send("Invalid access token");
            }
            else{
                request.user = payload;
                next();
            }
        })
    }
}

app.get("/user/tweets/feed/",authenticateUser,async (request,response)=>{
    // const user = request.params.user;
    const user_id = request.user.user_id;
    const username = request.user.username;
    const query = `
        SELECT user.username, tweet.tweet, tweet.date_time FROM tweet
        INNER JOIN follower ON follower.following_user_id = tweet.user_id
        INNER JOIN user ON tweet.user_id = user.user_id
        WHERE follower.follower_user_id = ?
        ORDER BY tweet.date_time DESC
        LIMIT 4;
    `;
    const dbQuery = await db.all(query,[user_id]);
    if(dbQuery.length===0){
        response.status(404);
        response.send("No posts found");
    }
    else{
        response.status(200);
        response.send(dbQuery);
    }
});

app.get("/user/following/",authenticateUser,async (request,response)=>{
    const user_id = request.user.user_id;
    const query = `
        SELECT user.username
        FROM user INNER JOIN follower ON user.user_id = follower.following_user_id
        WHERE follower.follower_user_id = ?;
    `;
    const followingList = await db.all(query,[user_id]);
    if(followingList.length===0){
        response.status(400);
        response.send("Following list empty");
    }
    else{
        response.status(200);
        response.send(followingList);
    }
});

app.get("/user/followers/",authenticateUser,async (request,response)=>{
    const user_id = request.user.user_id;
    const query = `
        SELECT user.username
        FROM user INNER JOIN follower ON user.user_id = follower.follower_user_id
        WHERE follower.following_user_id = ?;
    `;
    const dbQuery = await db.all(query,[user_id]);
    if(dbQuery.length===0){
        // response.status(400);
        response.send("No followers found");
    }
    else{
        response.send(dbQuery);
    }
});


app.get("/tweets/:tweetId/",authenticateUser,async(request,response)=>{
    const username = request.user.username;
    const {tweetId} = request.params;

    const userQuery = `SELECT user_id FROM user WHERE username = ?;`;
    const user = await db.get(userQuery,[username]);

    if(!user){
        response.status(400);
        response.send("Invalid user");
    }

    const tweetIdQuery = `SELECT user_id, tweet, date_time FROM tweet WHERE tweet_id = ?;`;
    const tweetData = await db.get(tweetIdQuery,[tweetId]);
    // console.log(tweetId);
    if(!tweetData){
        response.status(404);
        response.send("Tweet not found");
        return;
    }

    const followerQuery = `SELECT * FROM follower 
                        WHERE follower_user_id = ?
                        AND following_user_id = ?;
                        `;
    const following = await db.get(followerQuery,[user.user_id,tweetData.user_id]);
    if(!following){
        response.status(401);
        response.send("Invalid Request");
    }

    const likesQuery = `SELECT COUNT(*) AS likes FROM like WHERE tweet_id = ?;`;
    const likesData = await db.get(likesQuery,[tweetId]);

    const repliesQuery = `SELECT COUNT(*) AS replies FROM reply
                        WHERE tweet_id = ?;
    `;
    const repliesData = await db.get(repliesQuery, [tweetId]);

    const result = {
        tweet : tweetData.tweet,
        likes : likesData.likes,
        replies : repliesData.replies,
        dateTime : tweetData.date_time
    };
    response.send(result);
});


app.get("/tweets/:tweetId/likes",authenticateUser,async (request,response)=>{
    const {tweetId} = request.params;
    const username = request.user.username;

    const userQuery = `SELECT * FROM user WHERE username=?;`;
    const user = await db.get(userQuery,[username]);
    if(!user){
        response.status(400);
        response.send("Invalid user");
    }

    const tweetQuery = `SELECT user_id,tweet,date_time FROM tweet WHERE tweet_id = ?;`;
    const tweetData = await db.get(tweetQuery,[tweetId]);
    if(!tweetData){
        response.status(400);
        response.send("Tweets not found");
    }

    const followQuery = `SELECT * FROM follower
    WHERE follower.follower_user_id = ? AND
    follower.following_user_id = ?;
    `;
    const isFollowing = await db.get(followQuery,[user.user_id,tweetData.user_id]);
    if(!isFollowing){
        response.status(401);
        response.send("Invalid Request");
    }

    const likesQuery = `
    SELECT user.username FROM like
    INNER JOIN user ON user.user_id = like.user_id
    WHERE tweet_id = ?;
    `;
    const likesData = await db.all(likesQuery,[tweetId]);
    const usernames = [];
    for(let uname of likesData){
        usernames.push(uname.username);
    }

    const res = {
        likes: usernames
    }
    response.send(res);
});

app.get("/tweets/:tweetId/replies/",authenticateUser,async (request,response)=>{
    const {tweetId} = request.params;
    const username = request.user.username;

    const userQuery = `SELECT * FROM user WHERE username = ?;`;
    const user = await db.get(userQuery,[username]);
    if(!user){
        response.status(400);
        response.send("Invalid user");
    }

    const tweetQuery = `SELECT user_id FROM tweet WHERE tweet.tweet_id = ?;`;
    const tweetData = await db.get(tweetQuery,[tweetId]);
    if(!tweetData){
        response.status(400);
        response.send("Tweet Not Found");
    }

    const followQuery = `
    SELECT * FROM follower
    WHERE follower.follower_user_id = ? AND 
    follower.following_user_id = ?;
    `;
    const isFollowing = await db.get(followQuery,[user.user_id,tweetData.user_id]);
    if(!isFollowing){
        response.status(401);
        response.send("Invalid Request");
        return;
    }

    const repliesQuery = `
    SELECT user.username, reply.reply 
    FROM reply
    INNER JOIN user ON user.user_id = reply.user_id
    WHERE reply.tweet_id = ?;`;
    const replies = await db.all(repliesQuery,[tweetId]);

    const result = {
        replies : replies
    }
    response.send(result);

});

app.get("/user/tweets/",authenticateUser,async (request,response)=>{
    const userId = request.user.user_id;
    const query = `
    SELECT Tweet.tweet,
    COUNT(Like.like_id) AS likes,
    COUNT(Reply.reply_id) AS replies,
    Tweet.date_time AS dateTime
    from Tweet
    LEFT JOIN Reply ON Reply.tweet_id = Tweet.tweet_id
    LEFT JOIN Like ON Like.tweet_id = Tweet.tweet_id
    WHERE 
        Tweet.user_id = ?
    GROUP BY 
        Tweet.tweet_id;
    
    `;
    const res = await db.all(query,[userId]);
    if(res.length===0){
        response.send("Tweet Not found.");
        return;
    }
    // const ans = {
    //     tweet: res.tweet,
    //     likes: res.likes,
    //     replies: res.replies,
    //     dateTime: res.dateTime
    // };
    response.send(res);
});

app.post("/user/tweets/",authenticateUser,async (request,response)=>{
    const userId = request.user.user_id;
    const {tweet} = request.body;
    const query =  `
        INSERT INTO Tweet(tweet,user_id,date_time)
        VALUES(?,?,?);
    `;
    const now = new Date().toISOString();
    await db.run(query,[tweet,userId,now]);
    response.send("Created a Tweet");
});


app.delete("/tweets/:tweetId/",authenticateUser,async(request,response)=>{
    const {tweetId} = request.params;
    const userId = request.user.user_id;

    const validity = `
        SELECT * FROM Tweet 
        WHERE 
            tweet_id = ? AND
            user_id = ?;
    `;
    const dbValidate = await db.get(validity,[tweetId,userId]);
    if(!dbValidate){
        response.status(401);
        response.send("Invalid Request");
        return;
    }

    const check = `
        SELECT * FROM Tweet WHERE tweet_id = ?;
    `;
    const dbCheck = await db.get(check,[tweetId]);
    if(!dbCheck){
        response.status(400);
        response.send("Tweet Not Found");
    }

    const query = `
        DELETE FROM Tweet WHERE tweet_id = ?;
    `;
    await db.run(query,[tweetId]);
    response.send("Tweet Removed");
})


