# Step-by-Step Manual to Set Up SciLog without Containers

## Set Up the Backend

### Mongo

The first part is to set up MongoDB if it is not already installed. You will need at least version 4.4. In the simplest case,
```
yum install mongodb-server
```
(on RedHat systems) or similar will suffice.

A production-ready setup, however, may require a replicated database server. Follow the MongoDB manuals in this case. For example, at PSI we operate a three-node replicated MongoDB server. A convenient option is to use the [Percona distribution](https://www.percona.com).

The needed database will be created automatically when the API server starts.

### API Server

#### Prerequisites

First, install Node.js and npm by following the instructions at https://nodejs.org/en/download/

```
npm version 6 or higher
Node version 14 or higher
```

#### Get code
```
git clone https://github.com/paulscherrerinstitute/scilog.git
cd scilog
git checkout main
```

#### Start Backend
```
# adjust configuration if needed (functionalAccounts.json), see section below
cd api
npm install
npm run test
export SESSION_SECRET=<a long random string>
npm run start
```

After that, the API server is running on http://localhost:3000. You can check that it is working by navigating to the [API explorer](http://localhost:3000/explorer)

#### Add Mongo indices

Just execute the commands in the file api/createIndexCommands.txt in a Mongo shell connected to your scilog repository.

#### Start Frontend
In a separate terminal, type the following commands
```
# you may want to adjust the configuration before (web/src/assets/config.json), see below
cd web
npm install
npm run test
npm run start
```

After that, the frontend can be reached at http://localhost:4200

### Set Up Configuration

The following configuration files need to be adjusted for your environment.

#### Backend

1. `api/functionalAccounts.json` : defines the functional accounts, such as admin, beamline accounts etc
2. `api/datasource.json` : defines the connection to the MongoDB, default settings are in the code
3. `oidc.json` : TODO
4. `SESSION_SECRET` environment variable : required, signs the session cookies used during OIDC login

```
# Example functionalAccounts.json with admin and one beamline account
[{
        "username": "scilog-admin",
        "firstName": "Admin",
        "lastName": "Scilog",
        "password": "...",
        "email": "scilog-admin@gmail.com",
        "roles": [
            "admin",
            "any-authenticated-user"
        ]
    },
    {
        "username": "swissfelaramis-alvra",
        "firstName": "Aramis",
        "lastName": "Alvra",
        "password": "...",
        "email": "swissfelaramis-alvra@gmail.com",
        "roles": [
            "swissfelaramis-alvra",
            "any-authenticated-user"
        ]
        "location": "/PSI/SWISSFEL/ARAMIS-ALVRA
    },

]


# Example datasource.json for connection to replica set cluster ()
{
    "name": "mongo",
    "connector": "mongodb",
    "url":"mongodb://scilogMaster:your-PWo@my-cluster-name-rs0.mongo.svc.cluster.local/scilog-development?replicaSet=rs0&authSource=scilog-development",
    "host": "",
    "port": "",
    "user": "",
    "password": "",
    "database": "scilog-development",
    "useNewUrlParser": true,
    "useUnifiedTopology": true
}


### Example OIDC configuration oidc.json
{
    "session": false,
    "provider": "oidc",
    "authScheme": "openid connect",
    "module": "passport-openidconnect",
    "failureFlash": true,
    "issuer": "https://kc.development.psi.ch/auth/realms/awi",
    "authorizationURL": "https://kc.development.psi.ch/auth/realms/awi/protocol/openid-connect/auth",
    "tokenURL": "https://kc.development.psi.ch/auth/realms/awi/protocol/openid-connect/token",
    "userInfoURL": "https://kc.development.psi.ch/auth/realms/awi/protocol/openid-connect/userinfo",
    "clientID": "scilog",
    "clientSecret": "yourSecretHere",
    "callbackURL": "http://localhost:3000/auth/keycloak/callback/",
    "scope": ["email", "profile", "openid"],
    "successRedirect": "http://localhost:4200/login",
    "skipUserProfile": false
}
```
#### Frontend

1. `web/src/assets/config.json` : defines the API server endpoint and OIDC connection details

```
# Example config.json file
{
    "lbBaseURL": "http://localhost:3000/",
    "oAuth2Endpoint": {
        "authURL": "auth/thirdparty/keycloak",
        "displayText": "keycloak IDP"
    }
}
```

Gravatar avatars are enabled by default. Set `"gravatarEnabled": false` in `web/src/assets/config.json` to show initials instead of profile images throughout the web app. The web app then skips avatar API requests, so it does not trigger backend Gravatar lookups. Omit the setting or set it to `true` to enable avatars. Reload the web app after changing this setting.

The optional `logo` replaces the SciLog mark in the toolbar and on the sign-in page with your own image, given as a web address or a path on the web server, such as `"logo": "assets/logo.png"`. To change the icon in the browser tab, replace `favicon.png`.

The optional `login` section puts your institute's name and photos on the sign-in page. Without it, the page shows the SciLog mark, or your `logo`, on a plain background.

```
"login": {
    "institute": "Your Institute",
    "photos": [
        {
            "src": "assets/login/hall.webp",
            "caption": "The experimental hall",
            "credit": "Name of the photographer"
        }
    ]
}
```

- `src` is a web address or a path on the web server. For the path above, put the file into the folder `assets/login` next to `assets/config.json`. Several photos take turns in the order they are listed.
- `caption` and `credit` are optional.
- `focus` (optional) says which part stays in view where the photo does not fit, such as `"50% 80%"` (from the left, from the top).
- `srcset` (optional) lists the photo in several sizes, such as `"assets/login/hall-1200.webp 1200w, assets/login/hall.webp 2400w"`, and the browser loads the one that fits the screen.




